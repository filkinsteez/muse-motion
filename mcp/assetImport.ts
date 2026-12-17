/**
 * Local file asset ingestion & beat assignment helpers for the MCP server.
 *
 * Wraps the real media modules (`probeMedia`, `sampleEdgeColor`, `sha256File`, `ensureProxy`)
 * and mirrors `server/routes/assets.ts` directory layout and sha256 dedupe, while copying
 * directly from disk without buffering large videos into memory or modifying originals.
 */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { newId } from '../src/engine/defaults.js';
import type { Asset, Project } from '../src/engine/schema.js';
import { probeMediaOrLottie, type IngestProbeResult } from '../server/media/lottie.js';
import { sampleEdgeColor, sha256File } from '../server/media/probe.js';
import { ensureProxy } from '../server/media/proxy.js';
import { errorMessage, slugify } from '../server/projects.js';

type AssetKind = Asset['kind'];
export type AssignRole = 'plate' | 'screen' | 'background' | 'device';

const ASSET_KINDS: readonly AssetKind[] = ['image', 'video', 'audio', 'avatar', 'device', 'lottie'];
const KIND_DIRS: Record<AssetKind, string> = {
  image: 'images',
  avatar: 'images',
  video: 'videos',
  audio: 'audio',
  device: 'devices',
  lottie: 'lottie',
};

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

function resolveKind(requested: AssetKind | undefined, probed: IngestProbeResult['kind'], fileName: string): AssetKind {
  if (!requested) return probed;
  if (!ASSET_KINDS.includes(requested)) {
    throw new Error(`"kind" must be one of ${ASSET_KINDS.join(', ')}`);
  }
  if (!compatibleKinds(probed).includes(requested)) {
    throw new Error(`"${fileName}" is ${probed === 'image' ? 'an' : 'a'} ${probed} file, so it can't be imported as ${requested}`);
  }
  return requested;
}

function extensionFor(fileName: string, probed: IngestProbeResult['kind']): string {
  const fromName = path.extname(fileName).slice(1).toLowerCase();
  if (/^[a-z0-9]{1,8}$/.test(fromName)) return fromName === 'jpeg' ? 'jpg' : fromName;
  return probed === 'video' ? 'mp4' : probed === 'audio' ? 'mp3' : probed === 'lottie' ? 'json' : 'png';
}

async function findDuplicate(dirAbs: string, sha256: string, size: number): Promise<string | undefined> {
  const nameRe = new RegExp(`-${sha256.slice(0, 8)}(?:${sha256.slice(8, 16)})?\\.[a-z0-9]+$`);
  const names = await fs.readdir(dirAbs).catch(() => [] as string[]);
  for (const name of names) {
    if (!nameRe.test(name)) continue;
    const abs = path.join(dirAbs, name);
    const stat = await fs.stat(abs).catch(() => undefined);
    if (stat?.isFile() && stat.size === size && (await sha256File(abs)) === sha256) return name;
  }
  return undefined;
}

async function copyFileAtomic(srcAbs: string, destAbs: string): Promise<void> {
  await fs.mkdir(path.dirname(destAbs), { recursive: true });
  const tmp = `${destAbs}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await fs.copyFile(srcAbs, tmp);
    await fs.rename(tmp, destAbs);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

export interface LocalImportResult {
  asset: Asset;
  deduplicatedOnDisk: boolean;
}

/**
 * Copies a local file into `<repoRoot>/assets/<dir>/<slug>-<sha8>.<ext>` (never touching the original),
 * dedupes by sha256, probes media metadata, samples `edgeColor`, and builds an H.264 preview proxy for videos.
 */
export async function importLocalFile(
  repoRoot: string,
  opts: {
    filePath: string;
    kind?: AssetKind;
    label?: string;
    placeholder?: boolean;
    onWarn?: (msg: string) => void;
  },
): Promise<LocalImportResult> {
  const absSrc = path.isAbsolute(opts.filePath) ? path.normalize(opts.filePath) : path.resolve(repoRoot, opts.filePath);
  const stat = await fs.stat(absSrc).catch(() => undefined);
  if (!stat?.isFile()) {
    throw new Error(`File not found or not a regular file: ${opts.filePath}`);
  }
  if (stat.size === 0) {
    throw new Error(`File is empty: ${opts.filePath}`);
  }

  const fileName = path.basename(absSrc);
  const sha256 = await sha256File(absSrc);
  let probe: IngestProbeResult;
  try {
    probe = await probeMediaOrLottie(absSrc);
  } catch (err) {
    throw new Error(`"${fileName}" is not a readable image, video, audio, or Lottie file (${errorMessage(err)})`);
  }

  const kind = resolveKind(opts.kind, probe.kind, fileName);
  const dirRel = `assets/${KIND_DIRS[kind]}`;
  const dirAbs = path.join(repoRoot, dirRel);
  await fs.mkdir(dirAbs, { recursive: true });

  const duplicate = await findDuplicate(dirAbs, sha256, stat.size);
  let rel: string;
  let deduplicatedOnDisk = false;
  if (duplicate) {
    rel = `${dirRel}/${duplicate}`;
    deduplicatedOnDisk = true;
  } else {
    const stem = slugify(path.parse(fileName).name, 48) || kind;
    const ext = extensionFor(fileName, probe.kind);
    let name = `${stem}-${sha256.slice(0, 8)}.${ext}`;
    const taken = await fs.stat(path.join(dirAbs, name)).then(() => true, () => false);
    if (taken) name = `${stem}-${sha256.slice(0, 16)}.${ext}`;
    rel = `${dirRel}/${name}`;
    await copyFileAtomic(absSrc, path.join(repoRoot, rel));
  }

  const destAbs = path.join(repoRoot, rel);
  const atSec = probe.kind === 'video' && probe.durationSec ? probe.durationSec / 2 : undefined;
  const edgeColor =
    probe.kind === 'audio' || probe.kind === 'lottie'
      ? undefined
      : await sampleEdgeColor(destAbs, { atSec }).catch((err: unknown) => {
          opts.onWarn?.(`Edge color sampling failed for ${rel}: ${errorMessage(err)}`);
          return undefined;
        });

  const proxyPath =
    probe.kind === 'video'
      ? await ensureProxy(repoRoot, rel, { hasAudio: probe.hasAudio }).catch((err: unknown) => {
          opts.onWarn?.(`Preview proxy generation failed for ${rel}: ${errorMessage(err)}`);
          return undefined;
        })
      : undefined;

  const timed = probe.kind !== 'image';
  const asset: Asset = {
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
    ...(opts.placeholder !== undefined ? { placeholder: opts.placeholder } : {}),
    label: opts.label?.trim() || fileName,
    source: {
      type: 'file',
      originalPath: absSrc,
      sha256,
      importedAt: new Date().toISOString(),
    },
  };

  return { asset, deduplicatedOnDisk };
}

/** Registers an asset in `project.assets` (reusing an existing id when path + kind match). */
export function registerAssetInProject(project: Project, incoming: Asset, explicitLabel?: string): { asset: Asset; reusedInProject: boolean } {
  const existing = project.assets.find(
    (a) => a.kind === incoming.kind && (a.path === incoming.path || (incoming.source.sha256 && a.source.sha256 === incoming.source.sha256)),
  );
  if (existing) {
    if (explicitLabel?.trim()) existing.label = explicitLabel.trim();
    if (incoming.proxyPath && !existing.proxyPath) existing.proxyPath = incoming.proxyPath;
    if (incoming.edgeColor && !existing.edgeColor) existing.edgeColor = incoming.edgeColor;
    return { asset: existing, reusedInProject: true };
  }
  project.assets.push(incoming);
  return { asset: incoming, reusedInProject: false };
}

/** Assigns an asset to a beat (scene plate, or phone screen/background/device). Mutates `project` in place. */
export function assignAssetToBeat(
  project: Project,
  asset: Asset,
  beatId: string,
  opts: { role?: AssignRole; plateTrimInFrame?: number } = {},
): { beatId: string; role: AssignRole } {
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat) {
    const ids = project.beats.map((b) => b.id).join(', ') || '(none)';
    throw new Error(`Beat "${beatId}" not found in project "${project.id}". Available beats: ${ids}`);
  }

  if (beat.type === 'scene') {
    if (asset.kind !== 'video' && asset.kind !== 'image') {
      throw new Error(`Scene beat "${beatId}" plate requires a video or image asset (got "${asset.kind}").`);
    }
    beat.plate = asset.id;
    if (opts.plateTrimInFrame !== undefined) {
      beat.plateTrimInFrame = opts.plateTrimInFrame;
    }
    return { beatId: beat.id, role: 'plate' };
  }

  if (beat.type === 'phone') {
    const role: AssignRole = opts.role ?? (asset.kind === 'device' ? 'device' : 'screen');
    if (role === 'device') {
      beat.device = { kind: 'asset', asset: asset.id };
      return { beatId: beat.id, role: 'device' };
    }
    if (role === 'background') {
      if (asset.kind !== 'image' && asset.kind !== 'video') {
        throw new Error(`Phone background requires an image or video asset (got "${asset.kind}").`);
      }
      beat.background = { kind: asset.kind, asset: asset.id, fit: 'cover' };
      return { beatId: beat.id, role: 'background' };
    }
    if (asset.kind !== 'image' && asset.kind !== 'video') {
      throw new Error(`Phone screen requires an image or video asset (got "${asset.kind}").`);
    }
    const nextState =
      asset.kind === 'video'
        ? { kind: 'video' as const, atFrame: 0, asset: asset.id }
        : { kind: 'image' as const, atFrame: 0, asset: asset.id, fit: 'cover' as const };
    if (beat.screen.length === 0) beat.screen.push(nextState);
    else beat.screen[0] = nextState;
    return { beatId: beat.id, role: 'screen' };
  }

  throw new Error(`Beat "${beatId}" is a card beat and cannot be assigned a media asset.`);
}
