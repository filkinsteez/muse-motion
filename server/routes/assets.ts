import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { newId } from '../../src/engine/defaults.js';
import type { Asset } from '../../src/engine/schema.js';
import { probeMediaOrLottie, type IngestProbeResult } from '../media/lottie.js';
import { sampleEdgeColor, sha256File } from '../media/probe.js';
import { ensureProxy, proxyRelPath } from '../media/proxy.js';
import { errorMessage, slugify } from '../projects.js';
import type { AssetStore } from '../storage/types.js';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonObject, resolveInsideRepo } from './http.js';

export const UPLOAD_LIMIT_BYTES = 2 * 1024 ** 3;

type AssetKind = Asset['kind'];
const ASSET_KINDS: readonly AssetKind[] = ['image', 'video', 'audio', 'avatar', 'device', 'lottie'];
const KIND_DIRS: Record<AssetKind, string> = {
  image: 'images',
  avatar: 'images',
  video: 'videos',
  audio: 'audio',
  device: 'devices',
  lottie: 'lottie',
};
const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/aac': 'aac',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  json: 'application/json',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
};

export interface UploadInput {
  file: File;
  kind?: string;
  originalPath?: string;
}

function compatibleKinds(probed: IngestProbeResult['kind']): readonly AssetKind[] {
  switch (probed) {
    case 'image':
      return ['image', 'avatar', 'device'];
    case 'video':
      return ['video', 'device'];
    case 'audio':
      return ['audio'];
    case 'lottie':
      return ['lottie'];
    default: {
      const unhandled: never = probed;
      throw new Error(`Unhandled media kind: ${String(unhandled)}`);
    }
  }
}

function resolveKind(requested: string | undefined, probed: IngestProbeResult['kind'], fileName: string): AssetKind {
  if (!requested) return probed;
  const kind = ASSET_KINDS.find((k) => k === requested);
  if (!kind) throw new HTTPException(400, { message: `"kind" must be one of ${ASSET_KINDS.join(', ')}` });
  if (!compatibleKinds(probed).includes(kind)) {
    throw new HTTPException(400, { message: `"${fileName}" is ${probed === 'image' ? 'an' : 'a'} ${probed} file, so it can't be imported as ${kind}` });
  }
  return kind;
}

function extensionFor(fileName: string, mimeType: string): string {
  const fromName = path.extname(fileName).slice(1).toLowerCase();
  if (/^[a-z0-9]{1,8}$/.test(fromName)) return fromName === 'jpeg' ? 'jpg' : fromName;
  return MIME_EXTENSIONS[mimeType.toLowerCase()] ?? 'bin';
}

function mimeForPath(relPath: string): string {
  const ext = path.extname(relPath).slice(1).toLowerCase();
  return EXT_TO_MIME[ext] ?? 'application/octet-stream';
}

async function stageUpload(file: File, dest: string): Promise<string> {
  const hash = createHash('sha256');
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(file.stream() as unknown as NodeReadableStream<Uint8Array>), tap, createWriteStream(dest, { flags: 'wx' }));
  return hash.digest('hex');
}

async function findDuplicate(dirAbs: string, sha256: string, size: number): Promise<string | undefined> {
  const nameRe = new RegExp(`-${sha256.slice(0, 8)}(?:${sha256.slice(8, 16)})?\\.[a-z0-9]+$`);
  for (const name of await fs.readdir(dirAbs)) {
    if (!nameRe.test(name)) continue;
    const abs = path.join(dirAbs, name);
    const stat = await fs.stat(abs).catch(() => undefined);
    if (stat?.isFile() && stat.size === size && (await sha256File(abs)) === sha256) return name;
  }
  return undefined;
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await fs.copyFile(from, to);
    await fs.rm(from, { force: true });
  }
}

/** Moves the staged upload to assets/<dir>/<slug>-<sha8>.<ext>, or returns the existing copy of identical content. */
async function placeAsset(
  root: string,
  staged: string,
  info: { kind: AssetKind; sha256: string; size: number; fileName: string; mimeType: string },
): Promise<string> {
  const dirRel = `assets/${KIND_DIRS[info.kind]}`;
  const dirAbs = path.join(root, dirRel);
  await fs.mkdir(dirAbs, { recursive: true });
  const duplicate = await findDuplicate(dirAbs, info.sha256, info.size);
  if (duplicate) return `${dirRel}/${duplicate}`;

  const stem = slugify(path.parse(info.fileName).name, 48) || info.kind;
  const ext = extensionFor(info.fileName, info.mimeType);
  let name = `${stem}-${info.sha256.slice(0, 8)}.${ext}`;
  const taken = await fs.stat(path.join(dirAbs, name)).then(() => true, () => false);
  if (taken) name = `${stem}-${info.sha256.slice(0, 16)}.${ext}`;
  await moveFile(staged, path.join(dirAbs, name));
  return `${dirRel}/${name}`;
}

/**
 * Local upload pipeline: stage + hash, probe, copy into assets/ (deduped by sha256), sample the edge color,
 * and build the H.264 preview proxy for videos. The uploaded bytes are never rewritten.
 */
export async function ingestUpload(root: string, input: UploadInput): Promise<Asset> {
  const { file } = input;
  const stagingDir = path.join(root, 'cache', 'uploads');
  await fs.mkdir(stagingDir, { recursive: true });
  const staged = path.join(stagingDir, `${randomUUID()}.part`);
  try {
    const sha256 = await stageUpload(file, staged);
    let probe: IngestProbeResult;
    try {
      probe = await probeMediaOrLottie(staged);
    } catch (err) {
      const reason = errorMessage(err).trim().split('\n').pop()?.replace(`${staged}: `, '') ?? '';
      throw new HTTPException(415, { message: `"${file.name}" is not a readable image, video, audio, or Lottie file (${reason})` });
    }
    const kind = resolveKind(input.kind, probe.kind, file.name);
    const rel = await placeAsset(root, staged, { kind, sha256, size: file.size, fileName: file.name, mimeType: file.type });
    const abs = path.join(root, rel);

    const atSec = probe.kind === 'video' && probe.durationSec ? probe.durationSec / 2 : undefined;
    const edgeColor =
      probe.kind === 'audio' || probe.kind === 'lottie'
        ? undefined
        : await sampleEdgeColor(abs, { atSec }).catch((err: unknown) => {
            console.warn(`[api] edge color sampling failed for ${rel}: ${errorMessage(err)}`);
            return undefined;
          });
    const proxyPath =
      probe.kind === 'video'
        ? await ensureProxy(root, rel, { hasAudio: probe.hasAudio }).catch((err: unknown) => {
            console.warn(`[api] preview proxy failed for ${rel}: ${errorMessage(err)}`);
            return undefined;
          })
        : undefined;

    const timed = probe.kind !== 'image';
    return {
      id: newId('asset'),
      kind,
      path: rel,
      ...(proxyPath ? { proxyPath } : {}),
      ...(probe.width ? { width: probe.width } : {}),
      ...(probe.height ? { height: probe.height } : {}),
      ...(timed && probe.fps ? { fps: probe.fps } : {}),
      ...(timed && probe.durationSec ? { durationSec: probe.durationSec } : {}),
      ...(timed && probe.frameCount ? { frameCount: probe.frameCount } : {}),
      ...(timed ? { hasAudio: probe.hasAudio } : {}),
      ...(edgeColor ? { edgeColor } : {}),
      label: file.name,
      source: {
        type: 'file',
        originalPath: input.originalPath || file.name,
        sha256,
        importedAt: new Date().toISOString(),
      },
    };
  } finally {
    await fs.rm(staged, { force: true });
  }
}

/**
 * Cloud ingest pipeline: probes a staged buffer in /tmp, deduplicates by sha256 in Neon Postgres,
 * stores the canonical object (and H.264 preview proxy for videos) in Private Vercel Blob.
 */
export async function ingestBufferToCloudAsset(
  assetStore: AssetStore,
  input: {
    bytes: Buffer;
    fileName: string;
    mimeType?: string;
    kind?: string;
    label?: string;
    originalPath?: string;
    placeholder?: boolean;
    actor?: string | null;
    existingBlobPathname?: string;
  },
): Promise<{ asset: Asset; deduplicated: boolean }> {
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-ingest-'));
  try {
    const ext = extensionFor(input.fileName, input.mimeType ?? '');
    const tmpFile = path.join(tmpRoot, `input.${ext}`);
    await fs.writeFile(tmpFile, input.bytes);

    let probe: IngestProbeResult;
    try {
      probe = await probeMediaOrLottie(tmpFile);
    } catch (err) {
      const reason = errorMessage(err).trim().split('\n').pop()?.replace(`${tmpFile}: `, '') ?? '';
      throw new HTTPException(415, { message: `"${input.fileName}" is not a readable image, video, audio, or Lottie file (${reason})` });
    }

    const kind = resolveKind(input.kind, probe.kind, input.fileName);
    const existing = await assetStore.findBySha256(sha256);

    const stem = slugify(path.parse(input.fileName).name, 48) || kind;
    const rel = existing?.logicalPath ?? `assets/${KIND_DIRS[kind]}/${stem}-${sha256.slice(0, 8)}.${ext}`;
    const contentType = input.mimeType || mimeForPath(rel);

    let blobPathname = existing?.blobPathname ?? rel;
    if (!existing) {
      const uploaded = await assetStore.putBlob(rel, input.bytes, { contentType, allowOverwrite: true });
      blobPathname = uploaded.pathname;
    }
    if (input.existingBlobPathname && input.existingBlobPathname !== blobPathname) {
      await assetStore.deleteBlob(input.existingBlobPathname).catch(() => undefined);
    }

    const atSec = probe.kind === 'video' && probe.durationSec ? probe.durationSec / 2 : undefined;
    const edgeColor =
      probe.kind === 'audio' || probe.kind === 'lottie'
        ? undefined
        : await sampleEdgeColor(tmpFile, { atSec }).catch(() => undefined);

    let proxyPath = existing?.proxyBlobPathname ?? undefined;
    if (probe.kind === 'video' && !proxyPath) {
      const stagingRel = rel;
      const stagingAbs = path.join(tmpRoot, stagingRel);
      await fs.mkdir(path.dirname(stagingAbs), { recursive: true });
      await fs.copyFile(tmpFile, stagingAbs);
      const builtProxyRel = await ensureProxy(tmpRoot, stagingRel, { hasAudio: probe.hasAudio }).catch(() => undefined);
      if (builtProxyRel) {
        const proxyBuf = await fs.readFile(path.join(tmpRoot, builtProxyRel));
        const targetProxy = proxyRelPath(rel);
        const uploadedProxy = await assetStore.putBlob(targetProxy, proxyBuf, {
          contentType: 'video/mp4',
          allowOverwrite: true,
        });
        proxyPath = uploadedProxy.pathname;
      }
    }

    const timed = probe.kind !== 'image';
    const record = await assetStore.upsert({
      id: existing?.id ?? newId('asset'),
      sha256,
      kind,
      logicalPath: rel,
      blobPathname,
      proxyBlobPathname: proxyPath ?? null,
      contentType,
      sizeBytes: input.bytes.byteLength,
      metadata: {
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        durationSec: probe.durationSec,
        frameCount: probe.frameCount,
        hasAudio: probe.hasAudio,
        edgeColor,
      },
      createdBy: input.actor ?? null,
    });

    const asset: Asset = {
      id: record.id,
      kind,
      path: rel,
      ...(proxyPath ? { proxyPath } : {}),
      ...(probe.width ? { width: probe.width } : {}),
      ...(probe.height ? { height: probe.height } : {}),
      ...(timed && probe.fps ? { fps: probe.fps } : {}),
      ...(timed && probe.durationSec ? { durationSec: probe.durationSec } : {}),
      ...(timed && probe.frameCount ? { frameCount: probe.frameCount } : {}),
      ...(timed ? { hasAudio: probe.hasAudio } : {}),
      ...(edgeColor ? { edgeColor } : {}),
      ...(input.placeholder !== undefined ? { placeholder: input.placeholder } : {}),
      label: input.label?.trim() || input.fileName,
      source: {
        type: 'file',
        originalPath: input.originalPath || input.fileName,
        sha256,
        importedAt: new Date().toISOString(),
      },
    };

    return { asset, deduplicated: Boolean(existing) };
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function requestActor(c: { get: (key: string) => unknown }): string | null {
  const user = c.get('museUser') as { email?: string | null; id?: string } | undefined;
  return user?.email ?? user?.id ?? null;
}

export function assetRoutes(ctx: ServerContext): Hono {
  const app = new Hono();

  // Direct multipart upload (used in local FS mode, or small <=4 MB files in cloud mode).
  app.post(
    '/upload',
    bodyLimit({ maxSize: UPLOAD_LIMIT_BYTES, onError: (c) => c.json({ error: 'Upload exceeds the 2 GB limit' }, 413) }),
    async (c) => {
      let body: Record<string, string | File>;
      try {
        body = await c.req.parseBody();
      } catch (err) {
        throw new HTTPException(400, { message: `Could not read the multipart upload: ${errorMessage(err)}` });
      }
      const file = body.file;
      if (!(file instanceof File)) {
        throw new HTTPException(400, { message: 'Send the media as multipart/form-data with a "file" field' });
      }
      if (file.size === 0) throw new HTTPException(400, { message: `"${file.name}" is empty` });

      if (ctx.storage.mode === 'cloud') {
        const bytes = Buffer.from(await file.arrayBuffer());
        const { asset } = await ingestBufferToCloudAsset(ctx.storage.assets, {
          bytes,
          fileName: file.name,
          mimeType: file.type || undefined,
          kind: optionalString(body.kind),
          originalPath: optionalString(body.originalPath),
          actor: requestActor(c),
        });
        return c.json(asset, 201);
      }

      const asset = await ingestUpload(ctx.repoRoot, {
        file,
        kind: optionalString(body.kind),
        originalPath: optionalString(body.originalPath),
      });
      return c.json(asset, 201);
    },
  );

  // Direct browser -> Private Vercel Blob upload token endpoint (bypasses 4.5 MB Function cap for large plates).
  app.post('/upload-token', jsonBodyLimit, async (c) => {
    if (ctx.storage.mode !== 'cloud') {
      throw new HTTPException(400, { message: 'Direct Blob client uploads are only enabled in cloud storage mode.' });
    }
    const body = (await c.req.json()) as HandleUploadBody;
    const response = await handleUpload({
      body,
      request: c.req.raw,
      onBeforeGenerateToken: async (pathname) => {
        const clean = pathname.replace(/^\/+/, '');
        if (!clean.startsWith('uploads/')) {
          throw new Error('Client upload pathname must start with "uploads/"');
        }
        return {
          allowedContentTypes: [
            'image/png',
            'image/jpeg',
            'image/webp',
            'image/gif',
            'image/svg+xml',
            'video/mp4',
            'video/quicktime',
            'video/webm',
            'audio/mpeg',
            'audio/wav',
            'audio/x-wav',
            'audio/aac',
            'audio/mp4',
            'model/gltf-binary',
            'application/json',
            'application/octet-stream',
          ],
          maximumSizeInBytes: UPLOAD_LIMIT_BYTES,
          addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {
        // Finalization happens synchronously via POST /api/assets/finalize after client upload resolves.
      },
    });
    return c.json(response);
  });

  // Finalize a direct Private Vercel Blob upload: probe, sample edgeColor, build proxy, register in Postgres.
  app.post('/finalize', jsonBodyLimit, async (c) => {
    if (ctx.storage.mode !== 'cloud') {
      throw new HTTPException(400, { message: 'Asset finalization is only used in cloud storage mode.' });
    }
    const body = await readJsonObject(c);
    const blobPathname = optionalString(body.blobPathname);
    const fileName = optionalString(body.fileName);
    if (!blobPathname || !fileName) {
      throw new HTTPException(400, { message: '"blobPathname" and "fileName" are required' });
    }
    const bytes = await ctx.storage.assets.getBlobBuffer(blobPathname);
    if (!bytes || bytes.byteLength === 0) {
      throw new HTTPException(404, { message: `Uploaded blob "${blobPathname}" not found` });
    }
    const { asset } = await ingestBufferToCloudAsset(ctx.storage.assets, {
      bytes,
      fileName,
      mimeType: optionalString(body.contentType),
      kind: optionalString(body.kind),
      label: optionalString(body.label),
      originalPath: fileName,
      actor: requestActor(c),
      existingBlobPathname: blobPathname,
    });
    return c.json(asset, 201);
  });

  app.get('/file/*', serveAssetFile(ctx));
  app.get('/proxy/*', serveAssetProxy(ctx));

  return app;
}

function decodeSafeSubPath(raw: string, label: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new HTTPException(400, { message: `Invalid ${label} path` });
  }
  if (!decoded || decoded.includes('..') || decoded.includes('\0') || decoded.startsWith('/')) {
    throw new HTTPException(400, { message: `Invalid ${label} path` });
  }
  return decoded;
}

function parseSingleByteRange(header: string, total: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m) return null;
  const [, rawStart, rawEnd] = m;
  if (!rawStart && !rawEnd) return null;
  if (total <= 0) return 'unsatisfiable';
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    const start = Math.max(0, total - suffix);
    return { start, end: total - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Math.min(Number(rawEnd), total - 1) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || start > end) {
    return 'unsatisfiable';
  }
  return { start, end };
}

/** Serves an in-memory buffer with full HTTP Range (206 Partial Content) and HEAD support required by Safari/HTML5 <video>. */
export function serveBytesWithRange(
  req: Request,
  data: Uint8Array,
  contentType: string,
  extraHeaders: Record<string, string> = {},
): Response {
  const total = data.byteLength;
  const isHead = req.method === 'HEAD';
  const baseHeaders: Record<string, string> = {
    'content-type': contentType,
    'accept-ranges': 'bytes',
    ...extraHeaders,
  };
  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    const parsed = parseSingleByteRange(rangeHeader, total);
    if (parsed === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, 'content-range': `bytes */${total}` },
      });
    }
    if (parsed) {
      const slice = data.subarray(parsed.start, parsed.end + 1);
      return new Response(isHead ? null : new Uint8Array(slice), {
        status: 206,
        headers: {
          ...baseHeaders,
          'content-range': `bytes ${parsed.start}-${parsed.end}/${total}`,
          'content-length': String(slice.byteLength),
        },
      });
    }
  }
  return new Response(isHead ? null : new Uint8Array(data), {
    status: 200,
    headers: {
      ...baseHeaders,
      'content-length': String(total),
    },
  });
}

/** Authenticated delivery for /assets/* and /api/assets/file/* (presigned redirect to Private Vercel Blob in cloud mode, Range-capable static stream in FS mode). */
export function serveAssetFile(ctx: ServerContext) {
  return async (c: Context) => {
    const rawSubPath = c.req.path.replace(/^\/(?:api\/assets\/file|assets)\//, '');
    if (rawSubPath === c.req.path) {
      throw new HTTPException(400, { message: 'Invalid asset path' });
    }
    const subPath = decodeSafeSubPath(rawSubPath, 'asset');
    const logicalPath = `assets/${subPath}`;

    if (ctx.storage.mode === 'cloud') {
      const record = await ctx.storage.assets.findByLogicalPath(logicalPath);
      const blobPathname = record?.blobPathname ?? logicalPath;
      if (c.req.query('stream') === '1') {
        const buf = await ctx.storage.assets.getBlobBuffer(blobPathname);
        if (!buf) throw new HTTPException(404, { message: `Asset "${logicalPath}" not found` });
        return serveBytesWithRange(c.req.raw, buf, record?.contentType ?? mimeForPath(logicalPath), {
          'cache-control': 'private, max-age=300',
        });
      }
      const method = c.req.method === 'HEAD' ? 'head' : 'get';
      const presigned = await ctx.storage.assets.getPresignedUrl(blobPathname, { ttlSeconds: 900, method });
      if (!presigned) throw new HTTPException(404, { message: `Asset "${logicalPath}" not found` });
      // Presigned Private Blob URLs are cryptographically bound to HTTP method (get vs head);
      // no-store ensures browser caches never replay a GET-signed 307 for a subsequent HEAD (403).
      c.header('cache-control', 'no-store');
      c.header('vary', 'Origin');
      return c.redirect(presigned, 307);
    }

    const { abs } = resolveInsideRepo(ctx.repoRoot, logicalPath);
    const data = await fs.readFile(abs).catch(() => null);
    if (!data) throw new HTTPException(404, { message: `Asset "${logicalPath}" not found` });
    return serveBytesWithRange(c.req.raw, data, mimeForPath(logicalPath), {
      'cache-control': 'private, max-age=60',
    });
  };
}

/** Authenticated delivery for /cache/proxies/* and /api/assets/proxy/* (H.264 preview proxies). */
export function serveAssetProxy(ctx: ServerContext) {
  return async (c: Context) => {
    const rawSubPath = c.req.path.replace(/^\/(?:api\/assets\/proxy|cache\/proxies)\//, '');
    if (rawSubPath === c.req.path) {
      throw new HTTPException(400, { message: 'Invalid proxy path' });
    }
    const subPath = decodeSafeSubPath(rawSubPath, 'proxy');
    const logicalPath = `cache/proxies/${subPath}`;

    if (ctx.storage.mode === 'cloud') {
      const method = c.req.method === 'HEAD' ? 'head' : 'get';
      const presigned = await ctx.storage.assets.getPresignedUrl(logicalPath, { ttlSeconds: 900, method });
      if (!presigned) throw new HTTPException(404, { message: `Proxy "${logicalPath}" not found` });
      // Presigned Private Blob URLs are cryptographically bound to HTTP method (get vs head);
      // no-store ensures browser caches never replay a GET-signed 307 for a subsequent HEAD (403).
      c.header('cache-control', 'no-store');
      c.header('vary', 'Origin');
      return c.redirect(presigned, 307);
    }

    const { abs } = resolveInsideRepo(ctx.repoRoot, logicalPath);
    const data = await fs.readFile(abs).catch(() => null);
    if (!data) throw new HTTPException(404, { message: `Proxy "${logicalPath}" not found` });
    return serveBytesWithRange(c.req.raw, data, 'video/mp4', {
      'cache-control': 'private, max-age=60',
    });
  };
}
