import { createHash } from 'node:crypto';
import { existsSync, promises as fs, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { HTTPException } from 'hono/http-exception';
import { newId } from '../src/engine/defaults.js';
import type { Asset, FigmaSource } from '../src/engine/schema.js';
import { probeMedia } from './media/ffmpeg.js';
import { sampleEdgeColor, sha256File } from './media/probe.js';
import { errorMessage, writeFileAtomic } from './projects.js';
import type { AssetStore } from './storage/types.js';

const FIGMA_API = 'https://api.figma.com/v1';
export const DEFAULT_FIGMA_SCALE = 3;
const URL_KINDS = new Set(['design', 'file', 'proto']);
const KEY_RE = /^[A-Za-z0-9]{6,64}$/;
const NODE_ID_RE = /^[A-Za-z0-9]+(?::[A-Za-z0-9]+)*(?:;[A-Za-z0-9]+(?::[A-Za-z0-9]+)*)*$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const NO_TOKEN_MESSAGE =
  'Figma is not connected. Open Connections to link your Figma account, or set FIGMA_TOKEN=<token> in .env.local at the repo root, then retry.';

type FetchLike = typeof fetch;

export interface ParsedFigmaUrl {
  fileKey: string;   // the branch key for branch links
  nodeId: string;    // '1:2'
  mainFileKey?: string;
}

export interface FigmaCallOptions {
  root: string;
  token: string | undefined;
  /** 'pat' sends X-Figma-Token; 'oauth' sends Authorization: Bearer. */
  authMode?: 'pat' | 'oauth';
  fetch?: FetchLike;
  /** When set (cloud mode), exports upload to Private Vercel Blob instead of writing into the repo. */
  assetStore?: AssetStore;
  actor?: string | null;
}

interface NodeMeta {
  nodeName?: string;
  version?: string;
  lastModified?: string;
}

function badRequest(message: string): HTTPException {
  return new HTTPException(400, { message });
}

export function parseFigmaUrl(input: string): ParsedFigmaUrl {
  const raw = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw badRequest(`Not a valid link: ${raw}`);
  }
  const host = url.hostname.toLowerCase();
  if (host !== 'figma.com' && !host.endsWith('.figma.com')) throw badRequest(`Not a Figma link: ${raw}`);

  const [kind, key, branchMarker, branchKey] = url.pathname.split('/').filter(Boolean);
  if (!kind || !URL_KINDS.has(kind) || !key) {
    throw badRequest('Expected a Figma frame link like https://www.figma.com/design/<fileKey>/<name>?node-id=1-2');
  }
  const fileKey = branchMarker === 'branch' && branchKey ? branchKey : key;
  if (!KEY_RE.test(fileKey)) throw badRequest(`Unexpected Figma file key "${fileKey}"`);

  // URLSearchParams decodes %3A; links use '1-2' (new) or '1:2' (old).
  const nodeParam = url.searchParams.get('node-id')?.trim();
  if (!nodeParam) {
    throw badRequest('The link has no node-id. In Figma, select the frame, right-click, and choose Copy link to selection.');
  }
  const nodeId = nodeParam.replace(/-/g, ':');
  if (!NODE_ID_RE.test(nodeId)) throw badRequest(`Unexpected Figma node-id "${nodeParam}"`);
  return { fileKey, nodeId, ...(fileKey !== key ? { mainFileKey: key } : {}) };
}

/** Read fresh on every call so a token added to .env.local works without restarting the server. */
export function readFigmaToken(root: string): string | undefined {
  let fromFile: string | undefined;
  try {
    fromFile = dotenv.parse(readFileSync(path.join(root, '.env.local'))).FIGMA_TOKEN?.trim();
  } catch {
    // No .env.local; fall back to the process environment.
  }
  return fromFile || process.env.FIGMA_TOKEN?.trim() || undefined;
}

function requireToken(token: string | undefined): string {
  if (!token) throw new HTTPException(400, { message: NO_TOKEN_MESSAGE });
  return token;
}

export function normalizeScale(value: unknown): number {
  if (value === undefined || value === null || value === '') return DEFAULT_FIGMA_SCALE;
  const scale = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(scale) || scale < 0.01 || scale > 4) throw badRequest('"scale" must be a number from 0.01 to 4');
  return Math.round(scale * 100) / 100;
}

/** assets/figma/<fileKey>/<node-id-with-dashes>_v<version>@<scale>x.png */
export function figmaAssetPath(fileKey: string, nodeId: string, version: string | undefined, scale: number): string {
  const nodeStem = nodeId.replace(/:/g, '-').replace(/;/g, '_');
  const versionStem = (version ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_');
  return `assets/figma/${fileKey}/${nodeStem}_v${versionStem}@${scale}x.png`;
}

function errorDetail(body: unknown): string {
  if (body && typeof body === 'object') {
    const { err, message } = body as { err?: unknown; message?: unknown };
    const text = typeof err === 'string' ? err : typeof message === 'string' ? message : '';
    if (text) return `: ${text}`;
  }
  return '';
}

function figmaHttpError(status: number, body: unknown, action: string): HTTPException {
  const detail = errorDetail(body);
  switch (status) {
    case 403:
      return new HTTPException(403, {
        message: `Figma denied access while ${action} (403${detail}). Check that FIGMA_TOKEN in .env.local is valid and not expired, and that its account can open this file.`,
      });
    case 404:
      return new HTTPException(404, {
        message: `Figma could not find the file while ${action} (404${detail}). Check the link, and that the token's account can open the file.`,
      });
    case 429:
      return new HTTPException(429, { message: `Figma rate limit reached while ${action} (429). Wait a minute, then retry.` });
    default:
      return new HTTPException(502, { message: `Figma API error ${status}${detail} while ${action}.` });
  }
}

async function figmaApi<T>(
  fetchImpl: FetchLike,
  token: string,
  authMode: 'pat' | 'oauth',
  apiPath: string,
  action: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${FIGMA_API}${apiPath}`, {
      headers: authMode === 'oauth' ? { Authorization: `Bearer ${token}` } : { 'X-Figma-Token': token },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new HTTPException(502, { message: `Could not reach the Figma API while ${action}: ${errorMessage(err)}` });
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!res.ok) throw figmaHttpError(res.status, body, action);
  if (body === undefined) throw new HTTPException(502, { message: `Figma returned a non-JSON response while ${action}.` });
  return body as T;
}

async function fetchNodeMeta(
  fetchImpl: FetchLike,
  token: string,
  authMode: 'pat' | 'oauth',
  fileKey: string,
  nodeId: string,
): Promise<NodeMeta> {
  const body = await figmaApi<{
    version?: string;
    lastModified?: string;
    nodes?: Record<string, { document?: { name?: string } } | null>;
  }>(fetchImpl, token, authMode, `/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}&depth=1`, 'reading the frame');
  const node = body.nodes?.[nodeId];
  if (!node?.document) {
    throw new HTTPException(404, {
      message: `Node ${nodeId} was not found in Figma file ${fileKey}. It may have been deleted; copy a fresh link to the frame.`,
    });
  }
  return { nodeName: node.document.name, version: body.version, lastModified: body.lastModified };
}

async function fetchExportPngBytes(
  fetchImpl: FetchLike,
  token: string,
  authMode: 'pat' | 'oauth',
  fileKey: string,
  nodeId: string,
  scale: number,
): Promise<Buffer> {
  const body = await figmaApi<{ err?: string | null; images?: Record<string, string | null> }>(
    fetchImpl,
    token,
    authMode,
    `/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=${scale}`,
    'exporting the PNG',
  );
  const imageUrl = body.images?.[nodeId];
  if (body.err || !imageUrl) {
    throw new HTTPException(502, {
      message: `Figma could not render node ${nodeId}${body.err ? `: ${body.err}` : ' (it may be hidden or empty)'}.`,
    });
  }
  let res: Response;
  try {
    // The render URL is pre-signed; never send the token there.
    res = await fetchImpl(imageUrl, { signal: AbortSignal.timeout(120_000) });
  } catch (err) {
    throw new HTTPException(502, { message: `Downloading the Figma export failed: ${errorMessage(err)}` });
  }
  if (!res.ok) throw new HTTPException(502, { message: `Downloading the Figma export failed (HTTP ${res.status}).` });
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw new HTTPException(502, { message: 'The Figma export is not a PNG.' });
  return bytes;
}

async function describePngBytes(bytes: Buffer): Promise<Pick<Asset, 'width' | 'height' | 'edgeColor'> & { sha256: string }> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const tmpFile = path.join(os.tmpdir(), `muse-figma-${sha256.slice(0, 12)}-${Date.now()}.png`);
  await fs.writeFile(tmpFile, bytes);
  try {
    const probe = await probeMedia(tmpFile).catch(() => ({ width: undefined, height: undefined }));
    const edgeColor = await sampleEdgeColor(tmpFile).catch(() => undefined);
    return {
      ...(probe.width ? { width: probe.width } : {}),
      ...(probe.height ? { height: probe.height } : {}),
      ...(edgeColor ? { edgeColor } : {}),
      sha256,
    };
  } finally {
    await fs.rm(tmpFile, { force: true }).catch(() => undefined);
  }
}

/** Exports into the versioned path (local disk or cloud Blob) unless already stored. */
async function exportVersioned(
  opts: FigmaCallOptions & { token: string; authMode: 'pat' | 'oauth'; fileKey: string; nodeId: string; version?: string; scale: number },
): Promise<{ rel: string; media: Pick<Asset, 'width' | 'height' | 'edgeColor'> & { sha256: string } }> {
  const rel = figmaAssetPath(opts.fileKey, opts.nodeId, opts.version, opts.scale);

  if (opts.assetStore) {
    const existing = await opts.assetStore.findByLogicalPath(rel);
    if (existing) {
      const meta = existing.metadata as { width?: number; height?: number; edgeColor?: string };
      return {
        rel,
        media: {
          ...(meta.width ? { width: meta.width } : {}),
          ...(meta.height ? { height: meta.height } : {}),
          ...(meta.edgeColor ? { edgeColor: meta.edgeColor } : {}),
          sha256: existing.sha256,
        },
      };
    }
    const bytes = await fetchExportPngBytes(opts.fetch ?? fetch, opts.token, opts.authMode, opts.fileKey, opts.nodeId, opts.scale);
    const media = await describePngBytes(bytes);
    const uploaded = await opts.assetStore.putBlob(rel, bytes, { contentType: 'image/png', allowOverwrite: true });
    await opts.assetStore.upsert({
      id: newId('asset'),
      sha256: media.sha256,
      kind: 'image',
      logicalPath: rel,
      blobPathname: uploaded.pathname,
      contentType: 'image/png',
      sizeBytes: bytes.byteLength,
      metadata: {
        width: media.width,
        height: media.height,
        edgeColor: media.edgeColor,
        figmaFileKey: opts.fileKey,
        figmaNodeId: opts.nodeId,
        figmaVersion: opts.version,
      },
      createdBy: opts.actor ?? null,
    });
    return { rel, media };
  }

  const abs = path.join(opts.root, rel);
  if (!existsSync(abs)) {
    const bytes = await fetchExportPngBytes(opts.fetch ?? fetch, opts.token, opts.authMode, opts.fileKey, opts.nodeId, opts.scale);
    await writeFileAtomic(abs, bytes);
  }
  const probe = await probeMedia(abs);
  const edgeColor = await sampleEdgeColor(abs).catch(() => undefined);
  return {
    rel,
    media: {
      ...(probe.width ? { width: probe.width } : {}),
      ...(probe.height ? { height: probe.height } : {}),
      ...(edgeColor ? { edgeColor } : {}),
      sha256: await sha256File(abs),
    },
  };
}

function figmaSource(base: { url: string; fileKey: string; nodeId: string; scale: number }, meta: NodeMeta): FigmaSource {
  return {
    ...base,
    ...(meta.nodeName ? { nodeName: meta.nodeName } : {}),
    ...(meta.version ? { version: meta.version } : {}),
    ...(meta.lastModified ? { lastModified: meta.lastModified } : {}),
  };
}

export async function importFigmaNode(opts: FigmaCallOptions & { url: string; scale?: unknown }): Promise<Asset> {
  const token = requireToken(opts.token);
  const authMode: 'pat' | 'oauth' = opts.authMode ?? 'pat';
  const fetchImpl = opts.fetch ?? fetch;
  const { fileKey, nodeId } = parseFigmaUrl(opts.url);
  const scale = normalizeScale(opts.scale);
  const meta = await fetchNodeMeta(fetchImpl, token, authMode, fileKey, nodeId);
  const { rel, media: { sha256, ...media } } = await exportVersioned({ ...opts, token, authMode, fileKey, nodeId, version: meta.version, scale });
  return {
    id: newId('asset'),
    kind: 'image',
    path: rel,
    ...media,
    label: meta.nodeName || `Figma ${nodeId}`,
    source: {
      type: 'figma',
      sha256,
      importedAt: new Date().toISOString(),
      figma: figmaSource({ url: opts.url.trim(), fileKey, nodeId, scale }, meta),
    },
  };
}

function figmaSourceOf(asset: unknown): { asset: Asset; figma: FigmaSource } {
  const candidate = asset as Asset | undefined;
  const figma = candidate?.source?.type === 'figma' ? candidate.source.figma : undefined;
  if (!candidate || typeof candidate.id !== 'string' || !figma) {
    throw badRequest('"asset" must be a Figma-imported asset (source.type "figma" with source.figma)');
  }
  if (typeof figma.fileKey !== 'string' || !KEY_RE.test(figma.fileKey)) throw badRequest('asset.source.figma.fileKey is invalid');
  if (typeof figma.nodeId !== 'string' || !NODE_ID_RE.test(figma.nodeId)) throw badRequest('asset.source.figma.nodeId is invalid');
  return { asset: candidate, figma };
}

/**
 * Re-exports into a new versioned file when the Figma file version changed. The previous file stays on
 * disk and the asset keeps its id, so beats that reference it pick up the new export.
 */
export async function resyncFigmaAsset(opts: FigmaCallOptions & { asset: unknown }): Promise<{ asset: Asset; changed: boolean }> {
  const token = requireToken(opts.token);
  const authMode: 'pat' | 'oauth' = opts.authMode ?? 'pat';
  const { asset, figma } = figmaSourceOf(opts.asset);
  const fetchImpl = opts.fetch ?? fetch;
  const scale = normalizeScale(figma.scale);
  const meta = await fetchNodeMeta(fetchImpl, token, authMode, figma.fileKey, figma.nodeId);
  const changed = meta.version !== figma.version;
  const rel = figmaAssetPath(figma.fileKey, figma.nodeId, meta.version, scale);
  if (!changed) {
    if (opts.assetStore) {
      if (await opts.assetStore.findByLogicalPath(rel)) return { asset, changed: false };
    } else if (existsSync(path.join(opts.root, rel))) {
      return { asset, changed: false };
    }
  }

  const { media: { sha256, ...media } } = await exportVersioned({
    ...opts,
    token,
    authMode,
    fileKey: figma.fileKey,
    nodeId: figma.nodeId,
    version: meta.version,
    scale,
  });
  const keepLabel = asset.label && asset.label !== figma.nodeName;
  const { width: _w, height: _h, edgeColor: _e, ...rest } = asset;
  return {
    changed,
    asset: {
      ...rest,
      path: rel,
      ...media,
      label: keepLabel ? asset.label : meta.nodeName || asset.label,
      source: {
        ...asset.source,
        type: 'figma',
        sha256,
        importedAt: new Date().toISOString(),
        figma: figmaSource({ url: figma.url, fileKey: figma.fileKey, nodeId: figma.nodeId, scale }, {
          nodeName: meta.nodeName ?? figma.nodeName,
          version: meta.version,
          lastModified: meta.lastModified,
        }),
      },
    },
  };
}
