// Plate motion analysis for reaction sync: decodes a scene plate with ffmpeg (small grayscale rawvideo at the project
// fps), measures per-frame motion energy inside each participant's character zones, and finds reaction onsets.
// Results are cached in cache/motion/<key>.json, keyed by plate path + size + mtime + fps + analysis width + zones.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MOTION_VERSION, type MotionData, type MotionEvent } from '../../src/engine/motion.js';
import type { Project, Rect, SceneBeat, ZonePart } from '../../src/engine/schema.js';
import { getAsset } from '../../src/engine/timeline.js';
import { resolveCharacterZones, sceneSpeakers, type ResolvedZone } from '../../src/engine/zones.js';
import { FFMPEG, probeMedia } from '../media/ffmpeg.js';
import { aboveBaseline, DEFAULT_ONSET_OPTIONS, detectOnsets, gaussianSmooth, normalizeTrack, type OnsetOptions } from './signal.js';

export const DEFAULT_ANALYSIS_WIDTH = 320;
/** Heads carry the reactions (nods, looks); hands are busy typing or writing, legs barely move. */
export const PART_WEIGHTS: Record<ZonePart, number> = { head: 1, body: 0.3, legs: 0.1 };

const PARAMS = {
  /** Bump when the analysis changes in ways the other parameters don't capture (invalidates cached results). */
  revision: 2,
  /** Per-pixel |Δ| below this many gray levels is compression noise. */
  noise: 2,
  /** Analysis region = union of zones grown by this fraction of its size on every side (background for flicker). */
  margin: 0.2,
  /** ±frames and percentile of the rolling baseline (per zone, then per track). */
  baselineRadius: 36,
  baselineQ: 0.3,
  scaleQ: 0.98,
  /** Gray levels per pixel: below this a track is "quiet" and its wiggles don't scale up to full reactions. */
  minScale: 0.6,
  smoothSigma: 1.25,
  onsets: DEFAULT_ONSET_OPTIONS,
};

export class MotionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 422 | 500,
  ) {
    super(message);
  }
}

export interface PlateMotion {
  version: number;
  key?: string;
  fps: number;
  plateFrameCount: number;
  participants: string[];
  /** participant → smoothed 0..1 motion per plate frame. */
  tracks: Record<string, number[]>;
  events: MotionEvent[];
  zones: ResolvedZone[];
  analysis: {
    width: number;
    height: number;
    /** Decoded region, plate px. */
    crop: Rect;
    weights: Record<ZonePart, number>;
    /** participant → raw energy that maps to 1.0 (gray levels per pixel). */
    scales: Record<string, number>;
    elapsedMs: number;
  };
  /** Per zone (same order as `zones`): mean |Δ| above noise minus the background's, gray levels per pixel. */
  zoneEnergy: number[][];
  background: number[];
  analyzedAt: string;
}

export interface AnalyzeOptions {
  fps: number;
  zones: ResolvedZone[];
  plateSize: { width: number; height: number };
  width?: number;
  onsets?: Partial<OnsetOptions>;
  signal?: AbortSignal;
}

const round = (v: number, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** Plate-px region to decode: the zones' union plus a margin, clamped to the plate, with even sizes. */
export function analysisCrop(zones: Rect[], plate: { width: number; height: number }, margin = PARAMS.margin): Rect {
  const x0 = Math.min(...zones.map((z) => z.x));
  const y0 = Math.min(...zones.map((z) => z.y));
  const x1 = Math.max(...zones.map((z) => z.x + z.width));
  const y1 = Math.max(...zones.map((z) => z.y + z.height));
  const mx = (x1 - x0) * margin;
  const my = (y1 - y0) * margin;
  const left = Math.floor(clamp01(x0 - mx) * plate.width);
  const top = Math.floor(clamp01(y0 - my) * plate.height);
  const right = Math.ceil(clamp01(x1 + mx) * plate.width);
  const bottom = Math.ceil(clamp01(y1 + my) * plate.height);
  const width = Math.min(plate.width - left, even(right - left));
  const height = Math.min(plate.height - top, even(bottom - top));
  return { x: left, y: top, width, height };
}

/**
 * Streams the plate as 8-bit grayscale rawvideo at `fps`, cropped and scaled to width × height, calling `onFrame`
 * with each frame in order (frame n = time n / fps, matching server/media/frames.ts). The buffer is reused.
 */
export function decodeGray(
  absPath: string,
  opts: { fps: number; crop: Rect; width: number; height: number; signal?: AbortSignal },
  onFrame: (frame: Uint8Array, index: number) => void,
): Promise<number> {
  const { crop, width, height } = opts;
  const vf = [`fps=${opts.fps}`, `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`, `scale=${width}:${height}:flags=area`, 'format=gray'].join(',');
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', absPath, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'];
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'], signal: opts.signal });
    const frameSize = width * height;
    const frame = new Uint8Array(frameSize);
    let filled = 0;
    let index = 0;
    let stderr = '';
    let failed: unknown;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-8000)));
    child.stdout.on('data', (chunk: Buffer) => {
      if (failed) return;
      let offset = 0;
      while (offset < chunk.length) {
        const n = Math.min(frameSize - filled, chunk.length - offset);
        frame.set(chunk.subarray(offset, offset + n), filled);
        filled += n;
        offset += n;
        if (filled === frameSize) {
          try {
            onFrame(frame, index++);
          } catch (err) {
            failed = err;
            child.kill('SIGKILL');
            return;
          }
          filled = 0;
        }
      }
    });
    child.on('error', reject);
    child.on('close', (code, sig) => {
      if (failed) return reject(failed);
      if (code !== 0) return reject(new Error(`ffmpeg exited with ${code ?? sig} decoding ${absPath}:\n${stderr.trim().split('\n').slice(-8).join('\n')}`));
      resolve(index);
    });
  });
}

interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function toPixels(zone: Rect, plate: { width: number; height: number }, crop: Rect, width: number, height: number): PixelRect {
  const sx = width / crop.width;
  const sy = height / crop.height;
  const x0 = Math.max(0, Math.min(width - 1, Math.round((zone.x * plate.width - crop.x) * sx)));
  const y0 = Math.max(0, Math.min(height - 1, Math.round((zone.y * plate.height - crop.y) * sy)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.round(((zone.x + zone.width) * plate.width - crop.x) * sx)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.round(((zone.y + zone.height) * plate.height - crop.y) * sy)));
  return { x0, y0, x1, y1 };
}

/** Analyzes one plate file. Pure apart from running ffmpeg; no cache. */
export async function analyzePlateMotion(absPath: string, opts: AnalyzeOptions): Promise<PlateMotion> {
  const started = performance.now();
  if (!opts.zones.length) throw new MotionError('No character zones to analyze', 422);
  const width = even(opts.width ?? DEFAULT_ANALYSIS_WIDTH);
  const crop = analysisCrop(opts.zones, opts.plateSize);
  const height = even((width * crop.height) / crop.width);
  const rects = opts.zones.map((z) => toPixels(z, opts.plateSize, crop, width, height));

  // Background: decoded pixels outside every zone (grown by 2 px). Mostly white plate; it tracks flicker and grain.
  const bgMask = new Uint8Array(width * height).fill(1);
  for (const r of rects) {
    for (let y = Math.max(0, r.y0 - 2); y < Math.min(height, r.y1 + 2); y++) bgMask.fill(0, y * width + Math.max(0, r.x0 - 2), y * width + Math.min(width, r.x1 + 2));
  }
  let bgCount = 0;
  for (const m of bgMask) bgCount += m;

  const zoneEnergy: number[][] = opts.zones.map(() => []);
  const background: number[] = [];
  const diff = new Uint8Array(width * height);
  let prev: Uint8Array | undefined;
  const frameCount = await decodeGray(absPath, { fps: opts.fps, crop, width, height, signal: opts.signal }, (frame) => {
    if (!prev) {
      prev = new Uint8Array(frame);
      zoneEnergy.forEach((e) => e.push(0));
      background.push(0);
      return;
    }
    let bgSum = 0;
    for (let p = 0; p < diff.length; p++) {
      const d = Math.abs(frame[p]! - prev[p]!);
      const v = d > PARAMS.noise ? d - PARAMS.noise : 0;
      diff[p] = v;
      if (bgMask[p]) bgSum += v;
    }
    const bg = bgCount ? bgSum / bgCount : 0;
    background.push(bg);
    rects.forEach((r, i) => {
      let sum = 0;
      for (let y = r.y0; y < r.y1; y++) {
        const row = y * width;
        for (let x = r.x0; x < r.x1; x++) sum += diff[row + x]!;
      }
      zoneEnergy[i]!.push(Math.max(0, sum / ((r.x1 - r.x0) * (r.y1 - r.y0)) - bg));
    });
    prev.set(frame);
  });
  if (frameCount === 0) throw new MotionError(`ffmpeg decoded no frames from ${absPath}`, 422);
  // Frame 0 has no predecessor; give it frame 1's energy so the track doesn't start with a fake rise.
  if (frameCount > 1) {
    zoneEnergy.forEach((e) => (e[0] = e[1]!));
    background[0] = background[1]!;
  }

  const excess = zoneEnergy.map((e) => aboveBaseline(e, PARAMS.baselineRadius, PARAMS.baselineQ));
  const order = sceneOrder(opts.zones);
  const tracks: Record<string, number[]> = {};
  const scales: Record<string, number> = {};
  const events: MotionEvent[] = [];
  const onsetOptions = { ...PARAMS.onsets, ...opts.onsets };
  for (const participant of order) {
    const members = opts.zones.map((z, i) => ({ z, i })).filter(({ z }) => z.participant === participant);
    const total = members.reduce((s, { z }) => s + PART_WEIGHTS[z.part], 0) || 1;
    const raw = Array.from({ length: frameCount }, (_, t) => members.reduce((s, { z, i }) => s + PART_WEIGHTS[z.part] * excess[i]![t]!, 0) / total);
    const { values, scale } = normalizeTrack(raw, {
      baselineRadius: PARAMS.baselineRadius,
      baselineQ: PARAMS.baselineQ,
      scaleQ: PARAMS.scaleQ,
      minScale: PARAMS.minScale,
    });
    const track = gaussianSmooth(values, PARAMS.smoothSigma).map((v) => clamp01(v));
    tracks[participant] = track.map((v) => round(v));
    scales[participant] = round(scale, 4);
    for (const onset of detectOnsets(track, onsetOptions, values)) {
      const byPart = new Map<ZonePart, number>();
      for (const { z, i } of members) {
        let s = 0;
        for (let t = onset.frame; t <= Math.max(onset.frame, onset.peakFrame); t++) s += excess[i]![t] ?? 0;
        byPart.set(z.part, (byPart.get(z.part) ?? 0) + PART_WEIGHTS[z.part] * s);
      }
      const part = [...byPart.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      events.push({ participant, plateFrame: onset.frame, strength: round(onset.strength), peakFrame: onset.peakFrame, endFrame: onset.endFrame, ...(part ? { part } : {}) });
    }
  }
  events.sort((a, b) => a.plateFrame - b.plateFrame || a.participant.localeCompare(b.participant));

  return {
    version: MOTION_VERSION,
    fps: opts.fps,
    plateFrameCount: frameCount,
    participants: order,
    tracks,
    events,
    zones: opts.zones,
    analysis: { width, height, crop, weights: { ...PART_WEIGHTS }, scales, elapsedMs: Math.round(performance.now() - started) },
    zoneEnergy: zoneEnergy.map((e) => e.map((v) => round(v, 4))),
    background: background.map((v) => round(v, 4)),
    analyzedAt: new Date().toISOString(),
  };
}

/** Participants in the order their zones first appear. */
function sceneOrder(zones: ResolvedZone[]): string[] {
  return [...new Set(zones.map((z) => z.participant))];
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'plate'
  );
}

const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');

/** Changes when a zone's rect, participant, or part changes (not how the label was decided). */
export function zonesHash(zones: ResolvedZone[]): string {
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  return sha1(JSON.stringify(zones.map((z) => [r4(z.x), r4(z.y), r4(z.width), r4(z.height), z.participant, z.part]))).slice(0, 12);
}

const inflight = new Map<string, Promise<PlateMotion>>();

export interface BeatMotion extends MotionData {
  key: string;
  zones: ResolvedZone[];
  participants: string[];
  analysis: PlateMotion['analysis'];
}

export interface BeatMotionOptions {
  /** Re-analyze even when a cached result exists. */
  refresh?: boolean;
  width?: number;
  signal?: AbortSignal;
  /** Called once when an analysis (not a cache hit) starts. */
  onAnalyze?: (info: { assetId: string; path: string }) => void;
}

/**
 * Motion for one scene beat: resolves the plate and zones, then returns the cached analysis or runs (and caches) it.
 * Throws MotionError with an HTTP-style status for unusable input.
 */
export async function getBeatMotion(repoRoot: string, project: Project, beatId: string, opts: BeatMotionOptions = {}): Promise<BeatMotion> {
  const beat = project.beats.find((b) => b.id === beatId);
  if (!beat) throw new MotionError(`Beat "${beatId}" not found in ${project.id}`, 404);
  if (beat.type !== 'scene') throw new MotionError(`Beat "${beatId}" is a ${beat.type} beat; motion needs a scene beat`, 422);
  const scene = beat as SceneBeat;
  const asset = getAsset(project, scene.plate);
  if (!asset) throw new MotionError(scene.plate ? `Plate asset "${scene.plate}" is missing` : `Scene "${beatId}" has no plate`, 422);
  if (asset.kind !== 'video') throw new MotionError(`Plate "${asset.id}" is a ${asset.kind}; motion needs a video plate`, 422);
  const zones = resolveCharacterZones(project, scene);
  if (!zones.length) throw new MotionError(`Scene "${beatId}" has no character zones; draw one per character (head, body, legs)`, 422);

  const absPath = path.resolve(repoRoot, asset.path);
  const file = await stat(absPath).catch(() => undefined);
  if (!file?.isFile()) throw new MotionError(`Plate file is missing: ${asset.path}`, 404);
  const width = even(opts.width ?? DEFAULT_ANALYSIS_WIDTH);
  const keyData = {
    v: MOTION_VERSION,
    path: asset.path,
    size: file.size,
    mtimeMs: Math.round(file.mtimeMs),
    fps: project.fps,
    width,
    zones: zonesHash(zones),
    params: sha1(JSON.stringify({ PARAMS, PART_WEIGHTS })).slice(0, 8),
  };
  const key = `${slug(asset.id)}-${sha1(JSON.stringify(keyData)).slice(0, 12)}`;
  const cacheFile = path.join(repoRoot, 'cache', 'motion', `${key}.json`);

  let cached = false;
  let plate: PlateMotion | undefined;
  if (!opts.refresh) {
    plate = await readFile(cacheFile, 'utf8')
      .then((text) => JSON.parse(text) as PlateMotion)
      .then((p) => (p.version === MOTION_VERSION && p.key === key ? p : undefined))
      .catch(() => undefined);
    cached = Boolean(plate);
  }
  if (!plate) {
    let job = inflight.get(key);
    if (!job) {
      opts.onAnalyze?.({ assetId: asset.id, path: asset.path });
      job = (async () => {
        const plateSize = asset.width && asset.height ? { width: asset.width, height: asset.height } : await probePlateSize(absPath);
        const result = { ...(await analyzePlateMotion(absPath, { fps: project.fps, zones, plateSize, width, signal: opts.signal })), key };
        await mkdir(path.dirname(cacheFile), { recursive: true });
        const tmp = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
        try {
          await writeFile(tmp, JSON.stringify(result));
          await rename(tmp, cacheFile);
        } catch (err) {
          await rm(tmp, { force: true });
          throw err;
        }
        return result;
      })();
      inflight.set(key, job);
      job.finally(() => inflight.delete(key)).catch(() => undefined);
    }
    plate = await job;
  }

  const speakers = sceneSpeakers(project, scene);
  const participants = [...plate.participants].sort((a, b) => rank(speakers, a) - rank(speakers, b));
  return {
    version: plate.version,
    projectId: project.id,
    beatId: scene.id,
    assetId: asset.id,
    fps: plate.fps,
    plateFrameCount: plate.plateFrameCount,
    trimIn: scene.plateTrimInFrame ?? 0,
    beatDuration: scene.durationFrames,
    participants,
    tracks: plate.tracks,
    events: plate.events,
    // Same rects, participants, and parts as the cached analysis (they're in the key); fresh labeling metadata.
    zones,
    cached,
    analyzedAt: plate.analyzedAt,
    key,
    analysis: plate.analysis,
  };
}

function rank(list: string[], id: string): number {
  const i = list.indexOf(id);
  return i < 0 ? list.length : i;
}

async function probePlateSize(absPath: string): Promise<{ width: number; height: number }> {
  const media = await probeMedia(absPath);
  if (!media.width || !media.height) throw new MotionError(`Could not read the plate size of ${absPath}`, 422);
  return { width: media.width, height: media.height };
}
