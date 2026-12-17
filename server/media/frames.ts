import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolvePunchInForFormat } from '../../src/compositions/device/motion';
import { activeScreenIndex, screenClock, videoSourceFrame } from '../../src/compositions/screens/screenState';
import type { FrameSourceMap, LayerId } from '../../src/engine/contracts';
import { deviceAspect, getCardPlateFit, getPhoneRest, getPlateFit } from '../../src/engine/defaults';
import { getFormat, type FormatSpec } from '../../src/engine/formats';
import { phoneRestRect, plateRect } from '../../src/engine/geometry';
import type { Asset, CardBeat, Frame, Locale, PhoneBeat, Project, SceneBeat } from '../../src/engine/schema';
import { buildTimeline, deviceOverlayAsPhoneBeat, getAsset, resolveCardPlate, resolveCardSecondaryPlate, resolveScenePlate, type ResolvedBeat } from '../../src/engine/timeline';
import { probeMedia, runFfmpeg, runFfprobeJson } from './ffmpeg';

export const MAX_FRAME_WIDTH = 1920;
// Widths round up to this step so small layout tweaks keep hitting the same cache.
const WIDTH_STEP = 128;
const CACHE_VERSION = 2;
// Missing runs closer than this are decoded in one ffmpeg pass.
const MERGE_GAP = 24;
const LOCK_STALE_MS = 10 * 60_000;
const LOCK_HEARTBEAT_MS = 30_000;

type FrameExt = 'jpg' | 'png';
type Usage = 'plate' | 'background' | 'screen';

export interface FrameSourceProgress {
  assetId: string;
  message: string;
  done?: number;
  total?: number;
}

export interface EnsureFrameSourcesOptions {
  repoRoot: string;
  /** Formats being rendered. The project's own formats are always added so the cache width stays stable across jobs. */
  formats: FormatSpec[];
  beatIds?: string[];
  /** Absolute timeline frames that will be rendered, [start, end). Default: the whole timeline. */
  frameRange?: [Frame, Frame];
  /** Exact timeline frames that will be rendered (snap). Combined with frameRange when both are set. */
  frames?: Frame[];
  /** Layers being rendered: plates and backgrounds only draw in 'combined', screens in 'phone' and 'combined'. Default: all. */
  layers?: LayerId[];
  /** Locales being rendered: each scene extracts the plate every one of them shows. Default: every plate a scene names. */
  locales?: Locale[];
  signal?: AbortSignal;
  onProgress?: (p: FrameSourceProgress) => void;
}

interface SourceInfo {
  width: number;
  height: number;
  durationSec: number;
  hasAlpha: boolean;
  colorMatrix: string;
  colorRange: 'tv' | 'pc';
}

interface FrameIndex {
  version: number;
  assetId: string;
  path: string;
  size: number;
  mtimeMs: number;
  fps: number;
  width: number;
  ext: FrameExt;
  /** Frames in the source at the project fps; VideoFrame clamps to frameCount - 1. */
  frameCount: number;
  source: SourceInfo;
  updatedAt: string;
}

/** Where a video is shown, kept so its display size can be computed once the source size is known. */
type DisplaySlot =
  | { usage: 'plate'; beat: SceneBeat; format: FormatSpec }
  | { usage: 'card-plate'; beat: CardBeat; format: FormatSpec }
  | { usage: 'background'; fit: 'cover' | 'contain'; format: FormatSpec }
  | { usage: 'screen'; beat: PhoneBeat; format: FormatSpec };

interface Need {
  asset: Asset;
  usages: Set<Usage>;
  /** Source frames at the project fps (before clamping to the source length). */
  frames: Set<Frame>;
  slots: DisplaySlot[];
}

function abortError(): Error {
  const err = new Error('Frame extraction cancelled');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'asset'
  );
}

function pad6(n: number): string {
  return String(n).padStart(6, '0');
}

/** Beat-relative frames of `rb` that the render will show. */
function beatFrames(rb: ResolvedBeat, opts: EnsureFrameSourcesOptions): Frame[] {
  const [rangeStart, rangeEnd] = opts.frameRange ?? [rb.start, rb.end];
  const lo = Math.max(rb.start, rangeStart);
  const hi = Math.min(rb.end, rangeEnd);
  if (opts.frames) return [...new Set(opts.frames)].filter((f) => f >= lo && f < hi).map((f) => f - rb.start);
  const out: Frame[] = [];
  for (let f = lo; f < hi; f++) out.push(f - rb.start);
  return out;
}

function addNeed(needs: Map<string, Need>, project: Project, assetId: string | undefined, usage: Usage): Need | undefined {
  const asset = getAsset(project, assetId);
  if (!asset || asset.kind !== 'video') return undefined;
  let need = needs.get(asset.id);
  if (!need) {
    need = { asset, usages: new Set(), frames: new Set(), slots: [] };
    needs.set(asset.id, need);
  }
  need.usages.add(usage);
  return need;
}

/** Distinct plate + trim pairs a scene shows in `locales` (undefined: the base plate and every locale override). */
function scenePlates(beat: SceneBeat, locales: Locale[] | undefined): { assetId: string | undefined; trimInFrame: Frame }[] {
  const keys = locales?.length ? locales : ['', ...Object.keys(beat.localePlates ?? {}), ...Object.keys(beat.localePlateTrims ?? {})];
  const plates = new Map<string, { assetId: string | undefined; trimInFrame: Frame }>();
  for (const locale of keys) {
    const plate = resolveScenePlate(beat, locale);
    plates.set(`${plate.assetId}@${plate.trimInFrame}`, plate);
  }
  return [...plates.values()];
}

/** Distinct plate + trim pairs a card shows in `locales` (undefined: the base plate and every locale override). */
function cardPlates(beat: CardBeat, locales: Locale[] | undefined): { assetId: string | undefined; trimInFrame: Frame }[] {
  if (beat.plateStyle === 'inline' && beat.showInlinePlates === false) return [];
  const keys = locales?.length ? locales : ['', ...Object.keys(beat.localePlates ?? {}), ...Object.keys(beat.localePlateTrims ?? {})];
  const plates = new Map<string, { assetId: string | undefined; trimInFrame: Frame }>();
  for (const locale of keys) {
    const plate = resolveCardPlate(beat, locale);
    plates.set(`${plate.assetId}@${plate.trimInFrame}`, plate);
  }
  const secondary = resolveCardSecondaryPlate(beat);
  if (secondary.assetId) plates.set(`${secondary.assetId}@${secondary.trimInFrame}`, secondary);
  return [...plates.values()];
}

/** Video assets the rendered frames draw, with the exact source frames each one needs. */
function collectNeeds(project: Project, formats: FormatSpec[], opts: EnsureFrameSourcesOptions): Map<string, Need> {
  const layers = opts.layers ?? ['phone', 'bubbles', 'combined'];
  const drawsBackground = layers.includes('combined');
  const drawsPhone = layers.includes('phone') || layers.includes('combined');
  const needs = new Map<string, Need>();
  const timeline = buildTimeline(project, opts.beatIds?.length ? { beatIds: opts.beatIds } : undefined);

  for (const rb of timeline.beats) {
    const frames = beatFrames(rb, opts);
    if (!frames.length) continue;
    const beat = rb.beat;
    switch (beat.type) {
      case 'scene': {
        if (!drawsBackground) break;
        for (const { assetId, trimInFrame } of scenePlates(beat, opts.locales)) {
          const need = addNeed(needs, project, assetId, 'plate');
          if (!need) continue;
          for (const f of frames) need.frames.add(trimInFrame + f);
          if (!need.slots.some((s) => s.usage === 'plate' && s.beat === beat)) {
            for (const format of formats) need.slots.push({ usage: 'plate', beat, format });
          }
        }
        break;
      }
      case 'phone': {
        if (drawsBackground && beat.background.kind === 'video') {
          const need = addNeed(needs, project, beat.background.asset, 'background');
          if (need) {
            for (const f of frames) need.frames.add(f);
            for (const format of formats) need.slots.push({ usage: 'background', fit: beat.background.fit ?? 'cover', format });
          }
        }
        if (!drawsPhone) break;
        for (const f of frames) {
          const state = beat.screen[activeScreenIndex(beat.screen, f)];
          if (state?.kind !== 'video') continue;
          const need = addNeed(needs, project, state.asset, 'screen');
          if (!need) continue;
          need.frames.add(videoSourceFrame(state, screenClock(beat, f)));
          if (!need.slots.some((s) => s.usage === 'screen' && s.beat === beat)) {
            for (const format of formats) need.slots.push({ usage: 'screen', beat, format });
          }
        }
        break;
      }
      case 'card': {
        if (!drawsBackground) break;
        for (const { assetId, trimInFrame } of cardPlates(beat, opts.locales)) {
          const need = addNeed(needs, project, assetId, 'plate');
          if (!need) continue;
          for (const f of frames) need.frames.add(trimInFrame + f);
          if (!need.slots.some((s) => s.usage === 'card-plate' && s.beat === beat)) {
            for (const format of formats) need.slots.push({ usage: 'card-plate', beat, format });
          }
        }
        break;
      }
      default: {
        const unhandled: never = beat;
        throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
      }
    }
  }
  if (drawsPhone) {
    for (const ro of timeline.deviceOverlays ?? []) {
      const asBeat = deviceOverlayAsPhoneBeat(ro.overlay);
      const frames = beatFrames({ beat: asBeat, index: ro.index, start: ro.start, end: ro.end }, opts);
      if (!frames.length) continue;
      for (const f of frames) {
        const state = asBeat.screen[activeScreenIndex(asBeat.screen, f)];
        if (state?.kind !== 'video') continue;
        const need = addNeed(needs, project, state.asset, 'screen');
        if (!need) continue;
        need.frames.add(videoSourceFrame(state, screenClock(asBeat, f)));
        if (!need.slots.some((s) => s.usage === 'screen' && s.beat === asBeat)) {
          for (const format of formats) need.slots.push({ usage: 'screen', beat: asBeat, format });
        }
      }
    }
  }
  return needs;
}

function fitWidth(src: { width: number; height: number }, box: { width: number; height: number }, mode: 'cover' | 'contain'): number {
  const sx = box.width / src.width;
  const sy = box.height / src.height;
  return src.width * (mode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy));
}

/** Largest on-screen width of the video across its uses, in frame px. */
function displayWidth(project: Project, need: Need, src: { width: number; height: number }): number {
  let widest = 0;
  for (const slot of need.slots) {
    let width: number;
    switch (slot.usage) {
      case 'plate':
        width = plateRect(src, getPlateFit(slot.beat, slot.format), slot.format).width;
        break;
      case 'card-plate':
        width = plateRect(src, getCardPlateFit(slot.beat, slot.format), slot.format).width;
        break;
      case 'background':
        width = fitWidth(src, slot.format, slot.fit);
        break;
      case 'screen': {
        // Account for keyframe pose heights and punch-in zoom so macro close-ups stay razor-sharp.
        const baseRest = getPhoneRest(slot.beat, slot.format);
        let maxHeight = baseRest.height;
        for (const pose of slot.beat.poses ?? []) {
          const h = pose.layout?.[slot.format.id]?.height;
          if (h && h > maxHeight) maxHeight = h;
        }
        const punchScale = slot.beat.punchIn ? resolvePunchInForFormat(slot.beat.punchIn, slot.format.id).scale : 1;
        const maxRest = { ...baseRest, height: maxHeight * Math.max(1, punchScale) };
        width = fitWidth(src, phoneRestRect(maxRest, deviceAspect(project, slot.beat)), 'cover');
        break;
      }
      default: {
        const unhandled: never = slot;
        throw new Error(`Unknown display slot: ${JSON.stringify(unhandled)}`);
      }
    }
    widest = Math.max(widest, width);
  }
  return widest;
}

function extractionWidth(display: number, sourceWidth: number): number {
  const wanted = display > 0 ? Math.ceil(display / WIDTH_STEP) * WIDTH_STEP : MAX_FRAME_WIDTH;
  const width = Math.min(MAX_FRAME_WIDTH, sourceWidth, wanted);
  return Math.max(2, width - (width % 2));
}

function colorMatrixName(colorSpace: string | undefined, height: number): string {
  switch (colorSpace) {
    case 'bt709':
      return 'bt709';
    case 'smpte170m':
    case 'bt470bg':
      return 'bt601';
    case 'bt2020nc':
    case 'bt2020c':
      return 'bt2020';
    case 'smpte240m':
      return 'smpte240m';
    case 'fcc':
      return 'fcc';
    default:
      return height >= 720 ? 'bt709' : 'bt601';
  }
}

async function probeSource(absPath: string): Promise<SourceInfo> {
  const media = await probeMedia(absPath);
  if (media.kind !== 'video' || !media.width || !media.height || !media.durationSec) {
    throw new Error(`${absPath} doesn't look like a video (ffprobe found ${media.kind}${media.width ? ` ${media.width}x${media.height}` : ''})`);
  }
  const info = await runFfprobeJson(['-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt,color_space,color_range', absPath]);
  const stream = info.streams?.[0] ?? {};
  const pixFmt = String(stream.pix_fmt ?? '');
  return {
    width: media.width,
    height: media.height,
    durationSec: media.durationSec,
    hasAlpha: /^(yuva|rgba|bgra|argb|abgr|gbrap|ya)/.test(pixFmt),
    colorMatrix: colorMatrixName(stream.color_space, media.height),
    colorRange: stream.color_range === 'pc' ? 'pc' : 'tv',
  };
}

async function readIndex(dir: string): Promise<FrameIndex | undefined> {
  try {
    const index = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8')) as FrameIndex;
    return index.version === CACHE_VERSION && index.frameCount > 0 ? index : undefined;
  } catch {
    return undefined;
  }
}

async function writeIndex(dir: string, index: FrameIndex): Promise<void> {
  const tmp = path.join(dir, `index.json.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(index, null, 2));
  await rename(tmp, path.join(dir, 'index.json'));
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Cross-process lock (other workers' snaps share the cache): an atomic mkdir holding the owner's pid, refreshed
 * while held, and taken over when the owner has exited or the lock is stale.
 */
async function withDirLock<T>(dir: string, signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
  const lock = path.join(dir, '.lock');
  for (;;) {
    try {
      await mkdir(lock);
      await writeFile(path.join(lock, 'owner'), String(process.pid));
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const info = await stat(lock).catch(() => undefined);
      const owner = Number(await readFile(path.join(lock, 'owner'), 'utf8').catch(() => ''));
      const ownerGone = Number.isInteger(owner) && owner > 0 && owner !== process.pid && !processAlive(owner);
      if (ownerGone || (info && Date.now() - info.mtimeMs > LOCK_STALE_MS)) {
        await rm(lock, { recursive: true, force: true });
        continue;
      }
      throwIfAborted(signal);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const heartbeat = setInterval(() => {
    const now = new Date();
    utimes(lock, now, now).catch(() => undefined);
  }, LOCK_HEARTBEAT_MS);
  try {
    return await fn();
  } finally {
    clearInterval(heartbeat);
    await rm(lock, { recursive: true, force: true });
  }
}

/** Contiguous [start, end) runs covering `frames`, merging gaps up to MERGE_GAP. */
function toRuns(frames: Frame[]): [Frame, Frame][] {
  const sorted = [...new Set(frames)].sort((a, b) => a - b);
  const runs: [Frame, Frame][] = [];
  for (const f of sorted) {
    const last = runs[runs.length - 1];
    if (last && f - last[1] <= MERGE_GAP) last[1] = f + 1;
    else runs.push([f, f + 1]);
  }
  return runs;
}

async function existingFrames(dir: string, ext: FrameExt): Promise<Set<Frame>> {
  const present = new Set<Frame>();
  const pattern = new RegExp(`^(\\d{6})\\.${ext}$`);
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const match = pattern.exec(name);
    if (match) present.add(Number(match[1]));
  }
  return present;
}

/**
 * Decodes project-fps frames [start, end) of the source into `dir` as NNNNNN.<ext>, numbered by source frame.
 * Seeks to a whole second at least 1 s early, then selects by timestamp with half-frame margins, so numbering
 * is exact. Returns how many frames ffmpeg produced (fewer at the end of the source).
 */
async function extractRun(absPath: string, index: FrameIndex, dir: string, run: [Frame, Frame], opts: EnsureFrameSourcesOptions, onFrames: (n: number) => void): Promise<number> {
  const [start, end] = run;
  const fps = index.fps;
  const seek = Math.max(0, Math.floor(start / fps) - 1);
  const from = (start - 0.5) / fps - seek;
  const to = (end - 0.5) / fps - seek;
  const { source, ext, width } = index;
  const filters = [
    `fps=${fps}`,
    `select='gte(t,${from.toFixed(6)})*lt(t,${to.toFixed(6)})'`,
    `scale=${width}:-2:flags=lanczos+accurate_rnd+full_chroma_int:in_color_matrix=${source.colorMatrix}:in_range=${source.colorRange}`,
    // Through RGB so the JPEG encoder's own conversion applies JFIF (BT.601 full range) correctly.
    `format=${ext === 'png' && source.hasAlpha ? 'rgba' : 'rgb24'}`,
  ];
  const tmp = path.join(dir, `.tmp-${process.pid}-${start}-${Date.now()}`);
  await mkdir(tmp, { recursive: true });
  try {
    await runFfmpeg(
      [
        '-loglevel', 'error',
        ...(seek > 0 ? ['-ss', String(seek)] : []),
        '-i', absPath,
        '-map', '0:v:0', '-an', '-sn', '-dn',
        '-vf', filters.join(','),
        '-fps_mode', 'passthrough',
        '-frames:v', String(end - start),
        '-start_number', String(start),
        ...(ext === 'jpg' ? ['-pix_fmt', 'yuvj420p', '-q:v', '2'] : ['-compression_level', '3']),
        path.join(tmp, `%06d.${ext}`),
      ],
      { signal: opts.signal, onProgress: (p) => p.frame !== undefined && onFrames(p.frame) },
    );
    const produced = (await readdir(tmp)).filter((name) => name.endsWith(`.${ext}`));
    // Renames are atomic, so readers never see a partly written frame.
    for (const name of produced) await rename(path.join(tmp, name), path.join(dir, name));
    return produced.length;
  } catch (err) {
    if (opts.signal?.aborted) throw abortError();
    throw err;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function ensureAssetFrames(project: Project, need: Need, opts: EnsureFrameSourcesOptions): Promise<{ urlPattern: string; frameCount: number }> {
  const { asset } = need;
  const absPath = path.resolve(opts.repoRoot, asset.path);
  const file = await stat(absPath).catch(() => undefined);
  if (!file?.isFile()) throw new Error(`Video "${asset.id}" is missing: ${asset.path}`);

  let source: SourceInfo | undefined;
  let dims = asset.width && asset.height ? { width: asset.width, height: asset.height } : undefined;
  if (!dims) {
    source = await probeSource(absPath);
    dims = source;
  }
  const ext: FrameExt = need.usages.has('screen') ? 'png' : 'jpg';
  const width = extractionWidth(displayWidth(project, need, dims), dims.width);
  const keyData = { v: CACHE_VERSION, path: asset.path, size: file.size, mtimeMs: Math.round(file.mtimeMs), fps: project.fps, width, ext };
  const key = `${slug(asset.id)}-${createHash('sha1').update(JSON.stringify(keyData)).digest('hex').slice(0, 12)}`;
  const dir = path.join(opts.repoRoot, 'cache', 'frames', key);
  const urlPattern = `/cache/frames/${key}/{frame}.${ext}`;
  await mkdir(dir, { recursive: true });

  return withDirLock(dir, opts.signal, async () => {
    let index = await readIndex(dir);
    if (!index) {
      source ??= await probeSource(absPath);
      index = {
        version: CACHE_VERSION,
        assetId: asset.id,
        path: asset.path,
        size: file.size,
        mtimeMs: file.mtimeMs,
        fps: project.fps,
        width,
        ext,
        frameCount: Math.max(1, Math.round(source.durationSec * project.fps)),
        source,
        updatedAt: new Date().toISOString(),
      };
      await writeIndex(dir, index);
    }

    // Two passes: if the source turns out shorter than its probed duration, clamp to the real last frame and retry.
    for (let pass = 0; pass < 2; pass++) {
      const last = index.frameCount - 1;
      const wanted = [...need.frames].map((f) => Math.min(Math.max(0, f), last));
      const present = await existingFrames(dir, ext);
      const missing = wanted.filter((f) => !present.has(f));
      if (!missing.length) break;
      const runs = toRuns(missing);
      const total = runs.reduce((sum, [a, b]) => sum + (b - a), 0);
      let done = 0;
      opts.onProgress?.({ assetId: asset.id, message: `${asset.id}: decoding ${total} frame${total === 1 ? '' : 's'} at ${width} px (${ext.toUpperCase()})`, done, total });
      let shortened = false;
      for (const run of runs) {
        throwIfAborted(opts.signal);
        const produced = await extractRun(absPath, index, dir, run, opts, (n) => {
          opts.onProgress?.({ assetId: asset.id, message: `${asset.id}: decoding`, done: done + n, total });
        });
        done += run[1] - run[0];
        if (produced < run[1] - run[0]) {
          if (produced === 0 && run[0] === 0) throw new Error(`ffmpeg produced no frames for ${asset.path}`);
          // The source ended early: its real length is run start + produced.
          index = { ...index, frameCount: Math.max(1, run[0] + produced), updatedAt: new Date().toISOString() };
          await writeIndex(dir, index);
          shortened = true;
          break;
        }
      }
      if (!shortened) break;
    }

    const present = await existingFrames(dir, ext);
    const last = index.frameCount - 1;
    const stillMissing = [...need.frames].map((f) => Math.min(Math.max(0, f), last)).filter((f) => !present.has(f));
    if (stillMissing.length) {
      throw new Error(`Could not extract frames ${stillMissing.slice(0, 5).map(pad6).join(', ')}${stillMissing.length > 5 ? '…' : ''} of ${asset.path}`);
    }
    return { urlPattern, frameCount: index.frameCount };
  });
}

export interface PlannedFrameNeed {
  assetId: string;
  usages: Usage[];
  frames: Frame[];
  ext: FrameExt;
  width?: number;
}

/** Pure planning view of which video assets and source frames `ensureFrameSources` will extract. */
export function planFrameSources(
  project: Project,
  opts: Pick<EnsureFrameSourcesOptions, 'formats' | 'beatIds' | 'frameRange' | 'frames' | 'layers' | 'locales'>,
): PlannedFrameNeed[] {
  const formats = [...new Map([...opts.formats, ...project.formats.map(getFormat)].map((f) => [f.id, f])).values()];
  const fullOpts: EnsureFrameSourcesOptions = { repoRoot: '', ...opts };
  const out: PlannedFrameNeed[] = [];
  for (const need of collectNeeds(project, formats, fullOpts).values()) {
    if (!need.frames.size) continue;
    const ext: FrameExt = need.usages.has('screen') ? 'png' : 'jpg';
    const dims = need.asset.width && need.asset.height ? { width: need.asset.width, height: need.asset.height } : undefined;
    out.push({
      assetId: need.asset.id,
      usages: [...need.usages],
      frames: [...need.frames].sort((a, b) => a - b),
      ext,
      width: dims ? extractionWidth(displayWidth(project, need, dims), dims.width) : undefined,
    });
  }
  return out;
}

/**
 * Extracts the video frames the render needs (plates as JPEG q2, phone screen recordings as PNG) into
 * cache/frames/<key>/NNNNNN.<ext>, numbered by source frame at the project fps, scaled to cover the largest
 * on-screen size (≤1920 px wide). Only frames inside the rendered beats, range, and layers are decoded;
 * the cache key covers path, size, mtime, fps, width, and file type.
 */
export async function ensureFrameSources(project: Project, opts: EnsureFrameSourcesOptions): Promise<FrameSourceMap> {
  const formats = [...new Map([...opts.formats, ...project.formats.map(getFormat)].map((f) => [f.id, f])).values()];
  const map: FrameSourceMap = {};
  for (const need of collectNeeds(project, formats, opts).values()) {
    throwIfAborted(opts.signal);
    if (!need.frames.size) continue;
    map[need.asset.id] = await ensureAssetFrames(project, need, opts);
  }
  return map;
}
