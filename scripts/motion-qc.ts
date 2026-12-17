// Motion-smoothness QC for rendered videos: decodes downscaled grayscale frames with ffmpeg-static,
// measures per-frame pixel change + block-matched (Lucas-Kanade refined) motion, and flags pops,
// hard starts/stops, stutter, and jerky velocity. Writes report.json, chart.png, and one contact
// sheet per flagged incident.
//
// Usage:
//   npx tsx scripts/motion-qc.ts <video.mp4> [--from <frame>] [--to <frame>] [--out <dir>]
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { FFMPEG, probeMedia } from '../server/media/ffmpeg';
import type { RenderManifest } from '../server/render/manifest';

const ANALYSIS_LONG_SIDE = 480;
const BLOCK = 32;
const COARSE_RADIUS = 12;
/** Mean luma per pixel of displacement added to a candidate's cost. */
const SEARCH_PENALTY = 0.03;
/** A candidate near last frame's dominant motion wins if it matches within this factor of the best. */
const PREDICTION_SLACK = 1.15;
const NOISE_SAD = 0.9;
const MIN_TEXTURE = 1.5;
const RELIABLE_RATIO = 0.55;
/** Matches longer than this (analysis px) must leave <= LONG_RELIABLE_RATIO of the change on texture >= LONG_MIN_TEXTURE. */
const LONG_VECTOR = 4;
const LONG_RELIABLE_RATIO = 0.45;
const LONG_MIN_TEXTURE = 2;
const VACATED_RATIO = 0.3;
const MIN_MOVING_BLOCKS = 5;
/** Above this share of changed blocks left unexplained by translation, a visibly changing frame's speed is unknown. */
const UNEXPLAINED_LIMIT = 0.6;
const UNKNOWN_MIN_DIFF = 1.5;
const CHANGE_PIXEL_DELTA = 16;

export interface FrameSample {
  frame: number;
  /** Mean absolute luma difference to the previous frame (0..255). */
  diff: number;
  /** The part of `diff` that motion doesn't explain (fades, content popping in, ghosted transitions), per-block luma averaged over the frame. */
  residual: number;
  /** Median speed of moving content in source px/frame; null when the change can't be explained by motion. */
  motion: number | null;
  /** 90th-percentile block speed in source px/frame. */
  motionP90: number;
  /** Mean block speed over all textured blocks (static blocks count as 0). */
  energy: number;
  /** Fraction of grid blocks with real change. */
  activeFrac: number;
  /** Fraction of grid blocks that changed but are not explained by translation (fades, appearances, cuts). */
  unexplainedFrac: number;
  /** Fraction of grid blocks whose zero-offset change is large (cut test). */
  changedFrac: number;
  /** Bounding box of changed pixels in source px, or null when nothing changed. */
  changeBox: [number, number, number, number] | null;
}

interface GrayPlane {
  w: number;
  h: number;
  data: Uint8Array;
}

function halve(src: GrayPlane): GrayPlane {
  const w = src.w >> 1;
  const h = src.h >> 1;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const r0 = 2 * y * src.w;
    const r1 = r0 + src.w;
    for (let x = 0; x < w; x++) {
      const i = 2 * x;
      data[y * w + x] = (src.data[r0 + i]! + src.data[r0 + i + 1]! + src.data[r1 + i]! + src.data[r1 + i + 1]! + 2) >> 2;
    }
  }
  return { w, h, data };
}

/** 3×3 binomial blur: keeps aliased UI text from breaking the gradient model in `lucasKanade`. */
function smooth(src: GrayPlane): GrayPlane {
  const { w, h } = src;
  const tmp = new Uint16Array(w * h);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = src.data[row + Math.max(0, x - 1)]!;
      const r = src.data[row + Math.min(w - 1, x + 1)]!;
      tmp[row + x] = l + 2 * src.data[row + x]! + r;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = Math.max(0, y - 1) * w;
    const row = y * w;
    const down = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) data[row + x] = (tmp[up + x]! + 2 * tmp[row + x]! + tmp[down + x]! + 8) >> 4;
  }
  return { w, h, data };
}

function pyramid(frame: GrayPlane): GrayPlane[] {
  const l0 = smooth(frame);
  const l1 = halve(l0);
  return [l0, l1, halve(l1)];
}

function bilinear(p: GrayPlane, fx: number, fy: number): number {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const i = y0 * p.w + x0;
  const a = p.data[i]!;
  const b = p.data[i + 1]!;
  const c = p.data[i + p.w]!;
  const d = p.data[i + p.w + 1]!;
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

/** Sum of |cur(x,y) - prev(x-dx, y-dy)| over a size×size block; stops early once it exceeds `limit`. */
function blockSad(cur: GrayPlane, prev: GrayPlane, x: number, y: number, size: number, dx: number, dy: number, limit: number): number {
  const w = cur.w;
  let sum = 0;
  for (let j = 0; j < size; j++) {
    const ci = (y + j) * w + x;
    const pi = (y + j - dy) * w + x - dx;
    for (let i = 0; i < size; i++) {
      const d = cur.data[ci + i]! - prev.data[pi + i]!;
      sum += d < 0 ? -d : d;
    }
    if (sum > limit) return sum;
  }
  return sum;
}

function inBounds(p: GrayPlane, x: number, y: number, size: number, dx: number, dy: number): boolean {
  return x - dx >= 0 && y - dy >= 0 && x - dx + size <= p.w && y - dy + size <= p.h;
}

function search(
  cur: GrayPlane,
  prev: GrayPlane,
  x: number,
  y: number,
  size: number,
  cx: number,
  cy: number,
  radius: number,
): { dx: number; dy: number; sad: number } {
  let best = { dx: 0, dy: 0, sad: Infinity };
  for (let dy = cy - radius; dy <= cy + radius; dy++) {
    for (let dx = cx - radius; dx <= cx + radius; dx++) {
      if (!inBounds(prev, x, y, size, dx, dy)) continue;
      // A small length penalty breaks near-ties on flat or repetitive texture in favour of shorter moves.
      const penalty = (Math.abs(dx) + Math.abs(dy)) * size * size * SEARCH_PENALTY;
      const s = blockSad(cur, prev, x, y, size, dx, dy, best.sad - penalty) + penalty;
      if (s < best.sad) best = { dx, dy, sad: s };
    }
  }
  return best;
}

/**
 * Iterative Lucas-Kanade refinement of a block translation starting from integer offset (dx, dy),
 * with bilinear warping. Returns the refined vector and the mean residual after warping.
 */
function lucasKanade(
  cur: GrayPlane,
  prev: GrayPlane,
  x: number,
  y: number,
  size: number,
  dx: number,
  dy: number,
): { vx: number; vy: number; residual: number } | null {
  const w = cur.w;
  if (x < 1 || y < 1 || x + size + 1 > cur.w || y + size + 1 > cur.h) return null;
  const n = size * size;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  let axx = 0;
  let axy = 0;
  let ayy = 0;
  for (let j = 0; j < size; j++) {
    const ci = (y + j) * w + x;
    for (let i = 0; i < size; i++) {
      const c = ci + i;
      const ix = (cur.data[c + 1]! - cur.data[c - 1]!) * 0.5;
      const iy = (cur.data[c + w]! - cur.data[c - w]!) * 0.5;
      gx[j * size + i] = ix;
      gy[j * size + i] = iy;
      axx += ix * ix;
      axy += ix * iy;
      ayy += iy * iy;
    }
  }
  const reg = n * 0.25;
  const a = axx + reg;
  const d = ayy + reg;
  const det = a * d - axy * axy;
  if (det <= 0) return null;

  let vx = dx;
  let vy = dy;
  const fits = (ux: number, uy: number) => x - ux >= 0 && y - uy >= 0 && x - ux + size + 1 < prev.w && y - uy + size + 1 < prev.h;
  if (!fits(vx, vy)) return null;
  let residual = 0;
  for (let iter = 0; iter < 3; iter++) {
    let bx = 0;
    let by = 0;
    residual = 0;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const it = cur.data[(y + j) * w + x + i]! - bilinear(prev, x + i - vx, y + j - vy);
        const k = j * size + i;
        bx += gx[k]! * it;
        by += gy[k]! * it;
        residual += Math.abs(it);
      }
    }
    residual /= n;
    if (iter === 2) break;
    // cur(x) = prev(x - v - u) ≈ warped - u·∇  =>  A u = -b
    const ux = Math.max(-1, Math.min(1, (axy * by - d * bx) / det));
    const uy = Math.max(-1, Math.min(1, (axy * bx - a * by) / det));
    if (!fits(vx + ux, vy + uy)) break;
    vx += ux;
    vy += uy;
  }
  return { vx, vy, residual };
}

function blockTexture(p: GrayPlane, x: number, y: number, size: number): number {
  let sum = 0;
  let n = 0;
  for (let j = 0; j < size - 1; j += 2) {
    const row = (y + j) * p.w + x;
    for (let i = 0; i < size - 1; i += 2) {
      const v = p.data[row + i]!;
      sum += Math.abs(p.data[row + i + 1]! - v) + Math.abs(p.data[row + i + p.w]! - v);
      n++;
    }
  }
  return n ? sum / n : 0;
}

function median(values: number[]): number {
  return quantile(values, 0.5);
}

function quantile(values: ArrayLike<number>, q: number): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  const pos = Math.max(0, Math.min(1, q)) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

interface BlockGrid {
  xs: number[];
  ys: number[];
}

function blockGrid(w: number, h: number): BlockGrid {
  const cols = Math.floor(w / BLOCK);
  const rows = Math.floor(h / BLOCK);
  const ox = Math.floor((w - cols * BLOCK) / 2);
  const oy = Math.floor((h - rows * BLOCK) / 2);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      xs.push(ox + c * BLOCK);
      ys.push(oy + r * BLOCK);
    }
  }
  return { xs, ys };
}

/** Measures change and motion between each pushed analysis frame and the one before it. */
export class MotionMeter {
  private prev: GrayPlane[] | null = null;
  private prevRaw: Uint8Array | null = null;
  /** Last frame's dominant block vector in analysis px, used to disambiguate repeating content. */
  private dominant: { dx: number; dy: number } | null = null;
  private readonly grid: BlockGrid;
  private readonly scale: number;

  constructor(
    private readonly w: number,
    private readonly h: number,
    sourceWidth: number,
  ) {
    this.grid = blockGrid(w, h);
    this.scale = sourceWidth / w;
  }

  push(frame: number, data: Uint8Array): FrameSample {
    const cur = pyramid({ w: this.w, h: this.h, data });
    const prev = this.prev;
    const prevRaw = this.prevRaw;
    this.prev = cur;
    this.prevRaw = data;
    const nBlocks = this.grid.xs.length;
    if (!prev || !prevRaw) {
      return { frame, diff: 0, residual: 0, motion: null, motionP90: 0, energy: 0, activeFrac: 0, unexplainedFrac: 0, changedFrac: 0, changeBox: null };
    }

    const a = data;
    const b = prevRaw;
    let diffSum = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.h; y++) {
      const row = y * this.w;
      for (let x = 0; x < this.w; x++) {
        const d = Math.abs(a[row + x]! - b[row + x]!);
        diffSum += d;
        if (d > CHANGE_PIXEL_DELTA) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const area = BLOCK * BLOCK;
    const speeds: number[] = [];
    const vxs: number[] = [];
    const vys: number[] = [];
    const predicted = this.dominant && Math.hypot(this.dominant.dx, this.dominant.dy) > 1.5 ? this.dominant : null;
    let textured = 0;
    let active = 0;
    let unexplained = 0;
    let changed = 0;
    let residualSum = 0;
    for (let k = 0; k < nBlocks; k++) {
      const x = this.grid.xs[k]!;
      const y = this.grid.ys[k]!;
      const sad0 = blockSad(cur[0]!, prev[0]!, x, y, BLOCK, 0, 0, Infinity) / area;
      if (sad0 > 12) changed++;
      const texture = Math.max(blockTexture(cur[0]!, x, y, BLOCK), blockTexture(prev[0]!, x, y, BLOCK));
      if (texture < MIN_TEXTURE) {
        if (sad0 >= NOISE_SAD) residualSum += sad0;
        continue;
      }
      textured++;
      if (sad0 < NOISE_SAD) continue;
      active++;
      // Sub-pixel motion around zero first: slow ease tails never reach a full analysis pixel.
      let fit = lucasKanade(cur[0]!, prev[0]!, x, y, BLOCK, 0, 0);
      if (!fit || fit.residual > RELIABLE_RATIO * sad0 || Math.hypot(fit.vx, fit.vy) > 1.5) {
        const c2 = search(cur[2]!, prev[2]!, x >> 2, y >> 2, BLOCK >> 2, 0, 0, COARSE_RADIUS);
        const c1 = search(cur[1]!, prev[1]!, x >> 1, y >> 1, BLOCK >> 1, c2.dx * 2, c2.dy * 2, 2);
        let c0 = search(cur[0]!, prev[0]!, x, y, BLOCK, c1.dx * 2, c1.dy * 2, 2);
        // Motion is temporally coherent: on repeating content (list rows) an alias can edge out the
        // true match, so a candidate near last frame's dominant motion wins any near-tie.
        if (predicted && (Math.abs(c0.dx - predicted.dx) > 2 || Math.abs(c0.dy - predicted.dy) > 2)) {
          const near = search(cur[0]!, prev[0]!, x, y, BLOCK, predicted.dx, predicted.dy, 2);
          if (near.sad <= PREDICTION_SLACK * c0.sad) c0 = near;
        }
        const integer = Number.isFinite(c0.sad) ? { vx: c0.dx, vy: c0.dy, residual: c0.sad / area } : null;
        const refined = integer ? lucasKanade(cur[0]!, prev[0]!, x, y, BLOCK, c0.dx, c0.dy) : null;
        fit = refined && integer && refined.residual < integer.residual ? refined : integer;
        // Content that moved must leave its old place changed too; a far match whose source area is
        // untouched is a coincidence (fading text, a new word "matching" a static one elsewhere).
        if (fit && Math.hypot(fit.vx, fit.vy) > 1.5) {
          const sx = x - Math.round(fit.vx);
          const sy = y - Math.round(fit.vy);
          const vacated = inBounds(prev[0]!, sx, sy, BLOCK, 0, 0) ? blockSad(cur[0]!, prev[0]!, sx, sy, BLOCK, 0, 0, Infinity) / area : sad0;
          if (vacated < VACATED_RATIO * sad0) fit = null;
        }
      }
      // Long jumps need a clean match on real texture: a new word or a list row half-matching similar
      // content far away is the usual false positive.
      const far = fit !== null && Math.hypot(fit.vx, fit.vy) > LONG_VECTOR;
      if (!fit || fit.residual > (far ? LONG_RELIABLE_RATIO : RELIABLE_RATIO) * sad0 || (far && texture < LONG_MIN_TEXTURE)) {
        unexplained++;
        residualSum += sad0;
        continue;
      }
      speeds.push(Math.hypot(fit.vx, fit.vy) * this.scale);
      vxs.push(fit.vx);
      vys.push(fit.vy);
    }
    this.dominant = vxs.length >= MIN_MOVING_BLOCKS ? { dx: Math.round(median(vxs)), dy: Math.round(median(vys)) } : null;

    // A visible change that translation can't explain (fades, ghosted blur on very fast moves, content
    // popping in) has no trustworthy speed; faint changes with too few matches count as still.
    const diff = diffSum / (this.w * this.h);
    // A small moving element (a list in a far-away phone) may give only a few matches; trust them when they agree.
    const mid = median(speeds);
    const agree = speeds.length >= 3 && speeds.every((s) => Math.abs(s - mid) <= 0.25 * mid);
    const enough = speeds.length >= MIN_MOVING_BLOCKS || active < MIN_MOVING_BLOCKS || agree;
    const explained = unexplained < UNEXPLAINED_LIMIT * active;
    let motion: number | null = enough && speeds.length ? mid : 0;
    if (diff >= UNKNOWN_MIN_DIFF && active >= MIN_MOVING_BLOCKS && !(enough && explained)) motion = null;
    return {
      frame,
      diff,
      residual: residualSum / nBlocks,
      motion,
      motionP90: speeds.length ? quantile(speeds, 0.9) : 0,
      energy: textured ? speeds.reduce((s, v) => s + v, 0) / textured : 0,
      activeFrac: active / nBlocks,
      unexplainedFrac: unexplained / nBlocks,
      changedFrac: changed / nBlocks,
      changeBox:
        maxX < 0
          ? null
          : [
              Math.round(minX * this.scale),
              Math.round(minY * this.scale),
              Math.round((maxX + 1) * this.scale),
              Math.round((maxY + 1) * this.scale),
            ],
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Event detection (pure; unit-tested on synthetic series)
// ---------------------------------------------------------------------------------------------

export type EventType = 'pop' | 'hard-start' | 'hard-stop' | 'stutter' | 'jerk';
export type Severity = 'minor' | 'moderate' | 'major';

export interface MotionEvent {
  type: EventType;
  /** The frame where the problem shows (the frame that arrives too fast, too still, or out of rhythm). */
  frame: number;
  /** First and last frame involved. */
  range: [number, number];
  /** Measured value divided by its threshold: 1 = just flagged, 3+ = major. */
  score: number;
  severity: Severity;
  detail: string;
  /** The motion starts from or ends in a hold (a still stretch of at least `minHoldFrames`). */
  atHold: boolean;
}

export interface SceneCut {
  frame: number;
  diff: number;
  changedFrac: number;
}

export type SeriesPoint = Pick<FrameSample, 'frame' | 'diff' | 'residual' | 'motion' | 'changedFrac' | 'unexplainedFrac'>;

/** Speeds are source px/frame for a 1080-px short side; `detectEvents` scales them by `pxScale`. */
export interface Thresholds {
  /** Below this speed and `restDiff`, a frame counts as still. */
  restSpeed: number;
  restDiff: number;
  /** Still frames in a row that make a hold. */
  minHoldFrames: number;
  /** Hard start/stop: speed goes from <= hardLowRatio × peak to peak within 1–2 frames, changing by at least this px/frame per frame… */
  hardAccel: number;
  /** …or this much when the low side is a hold (missing ease-in/out into or out of a pause). */
  hardAccelAtHold: number;
  hardLowRatio: number;
  /** The same test on picture change (luma/frame per frame), for frames whose speed is unknown. */
  hardDiff: number;
  hardDiffAtHold: number;
  /** Pop: 1–2 frame spike at least popRatio × the neighbours and popMinSpeed px/frame (or popMinDiff luma) above them. */
  popRatio: number;
  popMinSpeed: number;
  popMinDiff: number;
  /** Stutter (freeze): 1–2 frames at <= freezeRatio × the neighbours' speed while they move >= freezeMinSpeed… */
  freezeRatio: number;
  freezeMinSpeed: number;
  /** …or picture change <= freezeDiffRatio × the neighbours' while they change >= freezeMinDiff luma. */
  freezeDiffRatio: number;
  freezeMinDiff: number;
  /** Stutter (cadence): cadenceRun+ frames alternating >= cadenceDeviation above/below their neighbours' mean speed. */
  cadenceDeviation: number;
  cadenceMinSpeed: number;
  cadenceRun: number;
  /** Jerk (bump/dip): speed <= jerkRatio or >= 1/jerkRatio × the neighbours' mean and >= jerkMinDelta px/frame off it. */
  jerkRatio: number;
  jerkMinDelta: number;
  /** Jerk (step): one frame's speed change >= jerkStepRatio × the changes either side of it (velocity discontinuity). */
  jerkStepRatio: number;
  /** Speed-based events also need the picture change to move the same way by at least this fraction… */
  diffAgreement: number;
  /** …and to be at least this visible (mean luma change). */
  minVisibleDiff: number;
  /** Full-frame cut: most blocks change and the change is not explained by motion. */
  cutChangedFrac: number;
  cutUnexplainedFrac: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  restSpeed: 0.35,
  restDiff: 0.25,
  minHoldFrames: 2,
  hardAccel: 25,
  hardAccelAtHold: 12,
  hardLowRatio: 0.25,
  hardDiff: 5,
  hardDiffAtHold: 3,
  popRatio: 2.5,
  popMinSpeed: 12,
  popMinDiff: 3,
  freezeRatio: 0.3,
  freezeMinSpeed: 3,
  freezeDiffRatio: 0.5,
  freezeMinDiff: 1,
  cadenceDeviation: 0.3,
  cadenceMinSpeed: 4,
  cadenceRun: 3,
  jerkRatio: 0.6,
  jerkMinDelta: 10,
  jerkStepRatio: 2.5,
  diffAgreement: 0.15,
  minVisibleDiff: 0.5,
  cutChangedFrac: 0.6,
  cutUnexplainedFrac: 0.4,
};

export interface Detection {
  events: MotionEvent[];
  cuts: SceneCut[];
  holds: [number, number][];
}

export function severityOf(score: number): Severity {
  if (score >= 3) return 'major';
  if (score >= 1.5) return 'moderate';
  return 'minor';
}

function priority(type: EventType): number {
  switch (type) {
    case 'pop':
      return 4;
    case 'stutter':
      return 3;
    case 'hard-start':
    case 'hard-stop':
      return 2;
    case 'jerk':
      return 1;
    default: {
      const unhandled: never = type;
      throw new Error(`Unknown event type: ${String(unhandled)}`);
    }
  }
}

const fmt = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));

function runsOf(flags: boolean[]): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  flags.forEach((on, i) => {
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      runs.push([start, i - 1]);
      start = -1;
    }
  });
  if (start >= 0) runs.push([start, flags.length - 1]);
  return runs;
}

interface Signal {
  name: string;
  values: number[];
  unit: string;
  spike: number;
  hard: number;
  hardAtHold: number;
  freeze: number;
  freezeRatio: number;
}

/**
 * Flags motion problems in a contiguous per-frame series. Speed-based checks skip frames whose speed
 * is unknown (null); picture-change checks cover those.
 */
export function detectEvents(series: SeriesPoint[], t: Thresholds = DEFAULT_THRESHOLDS, pxScale = 1): Detection {
  const n = series.length;
  const v = series.map((p) => p.motion ?? Number.NaN);
  const d = series.map((p) => p.diff);
  const px = (value: number) => value * pxScale;
  const frameAt = (i: number) => series[i]!.frame;

  const isCut = series.map((p) => p.changedFrac >= t.cutChangedFrac && p.unexplainedFrac >= t.cutUnexplainedFrac);
  const cuts: SceneCut[] = series.filter((_, i) => isCut[i]).map((p) => ({ frame: p.frame, diff: p.diff, changedFrac: p.changedFrac }));
  const still = series.map((_, i) => !isCut[i] && v[i]! < px(t.restSpeed) && d[i]! < t.restDiff);
  const holdRuns = runsOf(still).filter(([a, b]) => b - a + 1 >= t.minHoldFrames);
  const inHold = new Array<boolean>(n).fill(false);
  for (const [a, b] of holdRuns) for (let i = a; i <= b; i++) inHold[i] = true;
  const usable = (values: number[], a: number, b: number) => {
    if (a < 0 || b >= n) return false;
    for (let i = a; i <= b; i++) if (isCut[i] || !Number.isFinite(values[i])) return false;
    return true;
  };

  const raw: MotionEvent[] = [];
  const add = (type: EventType, i0: number, i1: number, key: number, score: number, detail: string, atHold = false) =>
    raw.push({ type, frame: frameAt(key), range: [frameAt(i0), frameAt(i1)], score, severity: severityOf(score), detail, atHold });
  const span = (i: number, w: number) => (w === 1 ? `frame ${frameAt(i)}` : `frames ${frameAt(i)}-${frameAt(i + w - 1)}`);

  // When the dominant motion really changes speed, the picture change moves the same way; a speed-only
  // change comes from the median switching between objects or from false matches, so it is ignored.
  // Tiny elements (a tap indicator) moving oddly barely change the picture and aren't worth flagging.
  const changes = (value: number, ref: number, sign: 1 | -1) =>
    Math.max(value, ref) >= t.minVisibleDiff && (sign > 0 ? value >= (1 + t.diffAgreement) * ref : value <= (1 - t.diffAgreement) * ref);

  const speed: Signal = {
    name: 'speed',
    values: v,
    unit: 'px/f',
    spike: px(t.popMinSpeed),
    hard: px(t.hardAccel),
    hardAtHold: px(t.hardAccelAtHold),
    freeze: px(t.freezeMinSpeed),
    freezeRatio: t.freezeRatio,
  };
  const change: Signal = {
    name: 'picture change',
    values: d,
    unit: 'luma',
    spike: t.popMinDiff,
    hard: t.hardDiff,
    hardAtHold: t.hardDiffAtHold,
    freeze: t.freezeMinDiff,
    freezeRatio: t.freezeDiffRatio,
  };
  // Change that motion doesn't explain isolates in-screen transitions (sheets, crossfades, pop-ins)
  // from camera moves happening at the same time. A pause in it is not a stutter, so no freeze test.
  const unexplainedChange: Signal = { ...change, name: 'unmatched change', values: series.map((p) => p.residual), freeze: Infinity };
  for (const signal of [speed, change, unexplainedChange]) {
    const s = signal.values;
    const isSpeed = signal === speed;
    const agrees = (value: number, ref: number, sign: 1 | -1) => !isSpeed || changes(value, ref, sign);
    for (let i = 1; i < n - 1; i++) {
      for (const w of [1, 2]) {
        if (!usable(s, i - 1, i + w)) continue;
        const window = s.slice(i, i + w);
        const before = s[i - 1]!;
        const after = s[i + w]!;
        const dWindow = d.slice(i, i + w);
        const inner = Math.min(...window);
        const outer = Math.max(before, after);
        if (inner >= t.popRatio * outer && inner - outer >= signal.spike && agrees(Math.min(...dWindow), Math.max(d[i - 1]!, d[i + w]!), 1)) {
          const what = isSpeed ? `jump at ${fmt(inner)} px/f` : `${signal.name} spikes to ${fmt(inner)} luma (something appears, vanishes, or jumps)`;
          add('pop', i - 1, i + w, i, (inner - outer) / signal.spike, `${span(i, w)} ${what} vs ${fmt(before)}/${fmt(after)} ${signal.unit} around`);
        }
        // A dropped/repeated frame sits inside steady motion; a dip after a deceleration is a stop.
        const fastest = Math.max(...window);
        const moving = Math.min(before, after);
        const steady = (a: number, b: number) => Number.isFinite(b) && Math.abs(a - b) <= 0.5 * Math.max(a, b);
        if (
          moving >= signal.freeze &&
          fastest <= signal.freezeRatio * moving &&
          steady(before, s[i - 2] ?? Number.NaN) &&
          steady(after, s[i + w + 1] ?? Number.NaN) &&
          agrees(Math.max(...dWindow), Math.min(d[i - 1]!, d[i + w]!), -1)
        ) {
          const what = isSpeed ? `nearly frozen (${fmt(fastest)} px/f)` : `repeat the previous picture (${fmt(fastest)} luma change)`;
          add('stutter', i - 1, i + w, i, moving / signal.freeze, `${span(i, w)} ${what} mid-move vs ${fmt(before)}/${fmt(after)} ${signal.unit} around`);
        }
      }
    }

    const noun = signal.name;
    for (let i = 0; i < n; i++) {
      for (const k of [1, 2]) {
        const hi = s[i]!;
        const frames = `${k} frame${k > 1 ? 's' : ''}`;
        if (usable(s, i - k, i)) {
          const lo = s[i - k]!;
          const accel = (hi - lo) / k;
          const atHold = inHold[i - k]!;
          const threshold = atHold ? signal.hardAtHold : signal.hard;
          if (lo <= t.hardLowRatio * hi && s[i - 1]! <= hi && accel >= threshold && agrees(d[i]!, d[i - k]!, 1)) {
            add('hard-start', i - k, i, i, accel / threshold, `${atHold ? 'leaves a hold' : `${noun} jumps`} ${fmt(lo)} -> ${fmt(hi)} ${signal.unit} in ${frames} (no ease-in)`, atHold);
          }
        }
        if (usable(s, i, i + k)) {
          const lo = s[i + k]!;
          const accel = (hi - lo) / k;
          const atHold = inHold[i + k]!;
          const threshold = atHold ? signal.hardAtHold : signal.hard;
          if (lo <= t.hardLowRatio * hi && s[i + 1]! <= hi && accel >= threshold && agrees(d[i + k]!, d[i]!, -1)) {
            add('hard-stop', i, i + k, i, accel / threshold, `${atHold ? 'slams into a hold' : `${noun} drops`} ${fmt(hi)} -> ${fmt(lo)} ${signal.unit} in ${frames} (no ease-out)`, atHold);
          }
        }
      }
    }
  }

  // Speed relative to the mean of its two neighbours, kept only where the picture change agrees.
  const ratio = new Array<number>(n).fill(Number.NaN);
  for (let i = 1; i < n - 1; i++) {
    if (!usable(v, i - 1, i + 1)) continue;
    const mean = (v[i - 1]! + v[i + 1]!) / 2;
    if (mean < px(t.cadenceMinSpeed)) continue;
    const r = v[i]! / mean;
    if (changes(d[i]!, (d[i - 1]! + d[i + 1]!) / 2, r >= 1 ? 1 : -1)) ratio[i] = r;
  }
  const inCadence = new Array<boolean>(n).fill(false);
  for (let i = 1; i < n - 1; ) {
    let j = i;
    while (j < n - 1 && Math.abs(ratio[j]! - 1) >= t.cadenceDeviation && (j === i || Math.sign(ratio[j]! - 1) !== Math.sign(ratio[j - 1]! - 1))) j++;
    if (j - i >= t.cadenceRun) {
      const devs = ratio.slice(i, j).map((r) => Math.abs(r - 1));
      const mean = devs.reduce((s, x) => s + x, 0) / devs.length;
      add('stutter', i - 1, j, i, mean / t.cadenceDeviation, `uneven cadence: speed alternates fast/slow for ${j - i} frames (+/-${Math.round(mean * 100)}%)`);
      for (let k = i; k < j; k++) inCadence[k] = true;
    }
    i = Math.max(j, i + 1);
  }

  for (let i = 1; i < n - 1; i++) {
    const r = ratio[i]!;
    if (Number.isNaN(r) || inCadence[i]) continue;
    const mean = (v[i - 1]! + v[i + 1]!) / 2;
    const off = v[i]! - mean;
    if ((r <= t.jerkRatio || r >= 1 / t.jerkRatio) && Math.abs(off) >= px(t.jerkMinDelta)) {
      add('jerk', i - 1, i + 1, i, Math.abs(off) / px(t.jerkMinDelta), `speed ${off > 0 ? 'surges' : 'dips'} to ${fmt(v[i]!)} px/f between ${fmt(v[i - 1]!)} and ${fmt(v[i + 1]!)}`);
    }
  }
  for (let i = 2; i < n - 1; i++) {
    if (!usable(v, i - 2, i + 1)) continue;
    const step = v[i]! - v[i - 1]!;
    const around = Math.max(Math.abs(v[i - 1]! - v[i - 2]!), Math.abs(v[i + 1]! - v[i]!));
    if (
      Math.abs(step) >= px(t.jerkMinDelta) &&
      Math.abs(step) >= t.jerkStepRatio * around &&
      Math.abs(step) >= 0.3 * Math.max(v[i]!, v[i - 1]!) &&
      changes(d[i]!, d[i - 1]!, step > 0 ? 1 : -1)
    ) {
      add('jerk', i - 1, i, i, Math.abs(step) / px(t.jerkMinDelta), `speed steps ${fmt(v[i - 1]!)} -> ${fmt(v[i]!)} px/f in one frame (velocity kink)`);
    }
  }

  // A kept higher-priority event explains lower-priority ones on the same frames; same-type neighbours merge.
  const kept: MotionEvent[] = [];
  for (const e of [...raw].sort((a, b) => priority(b.type) - priority(a.type) || b.score - a.score)) {
    if (!kept.some((o) => priority(o.type) > priority(e.type) && e.frame >= o.range[0] && e.frame <= o.range[1])) kept.push(e);
  }
  kept.sort((a, b) => a.range[0] - b.range[0] || b.score - a.score);
  const events: MotionEvent[] = [];
  for (const e of kept) {
    const twin = events.find((o) => o.type === e.type && e.range[0] <= o.range[1] + 1 && e.range[1] >= o.range[0] - 1);
    if (!twin) {
      events.push({ ...e, range: [...e.range] });
      continue;
    }
    const range: [number, number] = [Math.min(twin.range[0], e.range[0]), Math.max(twin.range[1], e.range[1])];
    Object.assign(twin, e.score > twin.score ? { ...e, range } : { range, atHold: twin.atHold || e.atHold });
  }
  events.sort((a, b) => a.frame - b.frame);
  return { events, cuts, holds: holdRuns.map(([a, b]) => [frameAt(a), frameAt(b)]) };
}

export interface Incident {
  id: number;
  range: [number, number];
  frame: number;
  score: number;
  severity: Severity;
  events: MotionEvent[];
  beat?: string;
  /** "a -> b" when the incident straddles the cut from beat a to beat b. */
  beatBoundary?: string;
  sheet?: string;
}

/**
 * Groups events within a couple of frames of each other so one contact sheet covers one visible
 * problem; an incident never spans more than `maxSpan` frames, the width of a sheet.
 */
export function groupIncidents(events: MotionEvent[], gap = 2, maxSpan = 9): Incident[] {
  const sorted = [...events].sort((a, b) => a.range[0] - b.range[0]);
  const groups: MotionEvent[][] = [];
  for (const e of sorted) {
    const last = groups[groups.length - 1];
    const touches = last && e.range[0] - Math.max(...last.map((x) => x.range[1])) <= gap;
    if (last && touches && e.range[1] - last[0]!.range[0] < maxSpan) last.push(e);
    else groups.push([e]);
  }
  return groups.map((group, index) => {
    const top = group.reduce((a, b) => (b.score > a.score ? b : a));
    return {
      id: index + 1,
      range: [Math.min(...group.map((e) => e.range[0])), Math.max(...group.map((e) => e.range[1]))],
      frame: top.frame,
      score: top.score,
      severity: top.severity,
      events: group,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Drawing: tiny RGBA canvas with a 5×7 bitmap font (keeps the script free of canvas deps)
// ---------------------------------------------------------------------------------------------

type Rgb = [number, number, number];

interface RgbImage {
  w: number;
  h: number;
  data: Uint8Array;
}

const GLYPHS: Record<string, string> = {
  '0': '0E11131519110E', '1': '040C040404040E', '2': '0E11010204081F', '3': '1F02040201110E',
  '4': '02060A121F0202', '5': '1F101E0101110E', '6': '0608101E11110E', '7': '1F010204080808',
  '8': '0E11110E11110E', '9': '0E11110F01020C', A: '0E1111111F1111', B: '1E11111E11111E',
  C: '0E11101010110E', D: '1C12111111121C', E: '1F10101E10101F', F: '1F10101E101010',
  G: '0E11101711110F', H: '1111111F111111', I: '0E04040404040E', J: '0702020202120C',
  K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11111915131111',
  O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211',
  S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04',
  W: '1111111515150A', X: '11110A040A1111', Y: '1111110A040404', Z: '1F01020408101F',
  ' ': '00000000000000', '.': '00000000000C0C', ',': '00000000000C04', ':': '000C0C000C0C00',
  '-': '0000001F000000', '+': '0004041F040400', '/': '00010204081000', '#': '0A0A1F0A1F0A0A',
  '%': '18190204081303', '(': '02040808080402', ')': '08040202020408', '>': '08040201020408',
  '<': '02040810080402', '=': '00001F001F0000', '_': '0000000000001F', '[': '0E08080808080E',
  ']': '0E02020202020E', '|': '04040404040404', '*': '00150E1F0E1500', "'": '04040800000000',
};

class Canvas {
  readonly png: PNG;

  constructor(
    readonly w: number,
    readonly h: number,
    bg: Rgb = [255, 255, 255],
  ) {
    this.png = new PNG({ width: w, height: h });
    this.rect(0, 0, w, h, bg);
  }

  pixel(x: number, y: number, c: Rgb, alpha = 1): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const data = this.png.data;
    data[i] = Math.round(c[0] * alpha + data[i]! * (1 - alpha));
    data[i + 1] = Math.round(c[1] * alpha + data[i + 1]! * (1 - alpha));
    data[i + 2] = Math.round(c[2] * alpha + data[i + 2]! * (1 - alpha));
    data[i + 3] = 255;
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1): void {
    for (let yy = Math.max(0, Math.round(y)); yy < Math.min(this.h, Math.round(y + h)); yy++) {
      for (let xx = Math.max(0, Math.round(x)); xx < Math.min(this.w, Math.round(x + w)); xx++) this.pixel(xx, yy, c, alpha);
    }
  }

  frame(x: number, y: number, w: number, h: number, c: Rgb, thickness: number): void {
    this.rect(x - thickness, y - thickness, w + 2 * thickness, thickness, c);
    this.rect(x - thickness, y + h, w + 2 * thickness, thickness, c);
    this.rect(x - thickness, y, thickness, h, c);
    this.rect(x + w, y, thickness, h, c);
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Rgb, thickness = 1, alpha = 1, dash = 0): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const r = (thickness - 1) / 2;
    for (let s = 0; s <= steps; s++) {
      if (dash && Math.floor(s / dash) % 2 === 1) continue;
      const x = x0 + ((x1 - x0) * s) / steps;
      const y = y0 + ((y1 - y0) * s) / steps;
      for (let oy = -Math.floor(r); oy <= Math.ceil(r); oy++) for (let ox = -Math.floor(r); ox <= Math.ceil(r); ox++) this.pixel(x + ox, y + oy, c, alpha);
    }
  }

  /** Draws upper-cased text; returns the advance width. */
  text(x: number, y: number, s: string, c: Rgb, scale = 2): number {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const glyph = GLYPHS[ch] ?? GLYPHS[' ']!;
      for (let row = 0; row < 7; row++) {
        const bits = parseInt(glyph.slice(row * 2, row * 2 + 2), 16);
        for (let col = 0; col < 5; col++) if (bits & (0x10 >> col)) this.rect(cx + col * scale, y + row * scale, scale, scale, c);
      }
      cx += 6 * scale;
    }
    return cx - x;
  }

  label(x: number, y: number, s: string, fg: Rgb, bg: Rgb, scale = 2): void {
    this.rect(x, y, s.length * 6 * scale + 2 * scale, 9 * scale, bg, 0.85);
    this.text(x + scale, y + scale, s, fg, scale);
  }

  blit(img: RgbImage, x: number, y: number): void {
    for (let yy = 0; yy < img.h; yy++) {
      for (let xx = 0; xx < img.w; xx++) {
        const i = (yy * img.w + xx) * 3;
        this.pixel(x + xx, y + yy, [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!]);
      }
    }
  }

  async save(file: string): Promise<void> {
    await fs.writeFile(file, PNG.sync.write(this.png));
  }
}

function colorOf(type: EventType): Rgb {
  switch (type) {
    case 'pop':
      return [214, 31, 140];
    case 'hard-start':
      return [237, 125, 20];
    case 'hard-stop':
      return [214, 40, 40];
    case 'stutter':
      return [120, 60, 200];
    case 'jerk':
      return [190, 150, 0];
    default: {
      const unhandled: never = type;
      throw new Error(`Unknown event type: ${String(unhandled)}`);
    }
  }
}

/** Area-averaged crop + resize of an RGB frame. */
function resample(src: RgbImage, box: [number, number, number, number], outW: number, outH: number): RgbImage {
  const [bx0, by0, bx1, by1] = box;
  const data = new Uint8Array(outW * outH * 3);
  const sx = (bx1 - bx0) / outW;
  const sy = (by1 - by0) / outH;
  for (let y = 0; y < outH; y++) {
    const ya = Math.max(0, Math.floor(by0 + y * sy));
    const yb = Math.min(src.h, Math.max(ya + 1, Math.floor(by0 + (y + 1) * sy)));
    for (let x = 0; x < outW; x++) {
      const xa = Math.max(0, Math.floor(bx0 + x * sx));
      const xb = Math.min(src.w, Math.max(xa + 1, Math.floor(bx0 + (x + 1) * sx)));
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let yy = ya; yy < yb; yy++) {
        for (let xx = xa; xx < xb; xx++) {
          const i = (yy * src.w + xx) * 3;
          r += src.data[i]!;
          g += src.data[i + 1]!;
          b += src.data[i + 2]!;
          count++;
        }
      }
      const o = (y * outW + x) * 3;
      data[o] = count ? r / count : 255;
      data[o + 1] = count ? g / count : 255;
      data[o + 2] = count ? b / count : 255;
    }
  }
  return { w: outW, h: outH, data };
}

/** Washed-out current frame with red where luma changed since the previous frame. */
function diffHeat(cur: RgbImage, prev: RgbImage): RgbImage {
  const data = new Uint8Array(cur.data.length);
  for (let i = 0; i < cur.data.length; i += 3) {
    const y1 = 0.299 * cur.data[i]! + 0.587 * cur.data[i + 1]! + 0.114 * cur.data[i + 2]!;
    const y0 = 0.299 * prev.data[i]! + 0.587 * prev.data[i + 1]! + 0.114 * prev.data[i + 2]!;
    const a = Math.min(1, Math.abs(y1 - y0) / 40);
    const base = 175 + y1 * 0.3;
    data[i] = base * (1 - a) + 225 * a;
    data[i + 1] = base * (1 - a) + 20 * a;
    data[i + 2] = base * (1 - a) + 60 * a;
  }
  return { w: cur.w, h: cur.h, data };
}

// ---------------------------------------------------------------------------------------------
// Chart
// ---------------------------------------------------------------------------------------------

export interface BeatSpan {
  id: string;
  start: number;
  end: number;
}

interface ChartInput {
  title: string;
  samples: FrameSample[];
  detection: Detection;
  incidents: Incident[];
  beats: BeatSpan[];
  fps: number;
}

const SPEED_TICKS = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

async function renderChart(file: string, input: ChartInput): Promise<void> {
  const { samples, detection, incidents, beats } = input;
  const W = 1800;
  const left = 64;
  const right = 24;
  const speedTop = 96;
  const speedH = 320;
  const diffTop = speedTop + speedH + 34;
  const diffH = 130;
  const axisY = diffTop + diffH;
  const H = axisY + 76;
  const c = new Canvas(W, H);
  const first = samples[0]!.frame;
  const last = samples[samples.length - 1]!.frame;
  const plotW = W - left - right;
  const xOf = (frame: number) => left + ((frame - first + 0.5) / Math.max(1, last - first + 1)) * plotW;
  const frameW = plotW / Math.max(1, last - first + 1);

  const maxSpeed = Math.max(10, ...samples.map((s) => s.motion ?? 0));
  const speedMax = SPEED_TICKS.find((tick) => tick >= maxSpeed) ?? maxSpeed;
  const ySpeed = (v: number) => speedTop + speedH - Math.sqrt(Math.max(0, v) / speedMax) * speedH;
  const diffMax = Math.max(2, ...samples.map((s) => s.diff)) * 1.05;
  const yDiff = (v: number) => diffTop + diffH - (Math.max(0, v) / diffMax) * diffH;

  c.text(left, 12, input.title, [20, 20, 30], 2);
  beats.forEach((beat, i) => {
    const x0 = Math.max(left, xOf(beat.start) - frameW / 2);
    const x1 = Math.min(W - right, xOf(beat.end - 1) + frameW / 2);
    if (x1 <= x0) return;
    if (i % 2 === 0) c.rect(x0, speedTop, x1 - x0, axisY - speedTop, [246, 248, 252]);
    c.line(x0, 38, x0, axisY, [190, 196, 210], 1, 1, 3);
    c.text(x0 + 4, 40, beat.id.slice(0, Math.max(1, Math.floor((x1 - x0 - 8) / 12))), [110, 116, 130], 2);
  });
  for (const [a, b] of detection.holds) {
    const x0 = xOf(a) - frameW / 2;
    c.rect(x0, speedTop, xOf(b) + frameW / 2 - x0, speedH, [226, 232, 240]);
    c.rect(x0, diffTop, xOf(b) + frameW / 2 - x0, diffH, [226, 232, 240]);
  }
  for (const tick of SPEED_TICKS.filter((tick) => tick <= speedMax)) {
    const y = ySpeed(tick);
    c.line(left, y, W - right, y, [215, 218, 226], 1);
    c.text(left - 8 - String(tick).length * 12, y - 7, String(tick), [100, 105, 120], 2);
  }
  let kx = left + c.text(left, speedTop - 20, 'speed px/f (sqrt scale)', [60, 70, 90], 2) + 30;
  const key: [string, Rgb][] = [
    ['median', [30, 80, 200]],
    ['p90', [150, 185, 240]],
    ['unknown (fade / ghosted blur)', [170, 172, 184]],
  ];
  for (const [label, color] of key) {
    c.rect(kx, speedTop - 16, 22, 5, color);
    kx += 30 + c.text(kx + 30, speedTop - 20, label, [60, 70, 90], 2) + 30;
  }
  c.text(left, diffTop - 20, 'picture change (mean abs luma diff)', [60, 70, 90], 2);
  c.line(left, diffTop + diffH, W - right, diffTop + diffH, [150, 155, 170], 1);
  c.line(left, speedTop + speedH, W - right, speedTop + speedH, [150, 155, 170], 1);

  const step = input.fps >= 1 ? Math.round(input.fps) : 24;
  const span = last - first + 1;
  const every = span / step > 40 ? step * 5 : span / step > 16 ? step : Math.max(1, Math.round(step / 2));
  for (let f = Math.ceil(first / every) * every; f <= last; f += every) {
    const x = xOf(f);
    c.line(x, axisY, x, axisY + 6, [120, 125, 140], 1);
    c.text(x - String(f).length * 6, axisY + 10, String(f), [90, 95, 110], 2);
  }
  c.text(left, axisY + 30, 'FRAME', [90, 95, 110], 2);

  for (const cut of detection.cuts) c.line(xOf(cut.frame), speedTop, xOf(cut.frame), axisY, [120, 120, 120], 2, 1, 4);
  for (const incident of incidents) {
    for (const e of incident.events) {
      const color = colorOf(e.type);
      const x0 = xOf(e.range[0]) - frameW / 2;
      c.rect(x0, speedTop, xOf(e.range[1]) + frameW / 2 - x0, axisY - speedTop, color, 0.12);
      c.line(xOf(e.frame), speedTop, xOf(e.frame), axisY, color, 2, 0.8);
    }
  }

  const plot = (values: (number | null)[], y: (v: number) => number, color: Rgb, thickness: number) => {
    for (let i = 1; i < samples.length; i++) {
      const a = values[i - 1];
      const b = values[i];
      if (a == null || b == null) continue;
      c.line(xOf(samples[i - 1]!.frame), y(a), xOf(samples[i]!.frame), y(b), color, thickness);
    }
  };
  for (const s of samples) if (s.motion === null) c.rect(xOf(s.frame) - frameW / 2, speedTop + speedH - 8, Math.max(1, frameW), 8, [170, 172, 184]);
  plot(samples.map((s) => Math.min(s.motionP90, speedMax)), ySpeed, [150, 185, 240], 1);
  plot(samples.map((s) => s.motion), ySpeed, [30, 80, 200], 2);
  plot(samples.map((s) => s.diff), yDiff, [70, 75, 90], 2);

  const placed: { x: number; row: number }[] = [];
  for (const incident of incidents) {
    const x = xOf(incident.frame);
    let row = 0;
    while (row < 5 && placed.some((p) => p.row === row && Math.abs(p.x - x) < 44)) row++;
    placed.push({ x, row });
    const label = `#${incident.id}`;
    const color = colorOf(incident.events.reduce((a, b) => (b.score > a.score ? b : a)).type);
    c.label(x - label.length * 6 - 2, speedTop + 4 + row * 20, label, [255, 255, 255], color, 2);
  }

  let lx = left;
  const ly = axisY + 52;
  for (const type of ['pop', 'hard-start', 'hard-stop', 'stutter', 'jerk'] as const) {
    c.rect(lx, ly, 14, 14, colorOf(type));
    lx += 20 + c.text(lx + 20, ly, type, [40, 45, 60], 2) + 24;
  }
  c.rect(lx, ly, 14, 14, [226, 232, 240]);
  lx += 20 + c.text(lx + 20, ly, 'hold', [40, 45, 60], 2) + 24;
  c.line(lx, ly, lx, ly + 14, [120, 120, 120], 2, 1, 4);
  c.text(lx + 10, ly, 'full-frame cut', [40, 45, 60], 2);
  await c.save(file);
}

// ---------------------------------------------------------------------------------------------
// Contact sheets
// ---------------------------------------------------------------------------------------------

interface SheetPlan {
  incident: Incident;
  frames: number[];
  zoom: [number, number, number, number];
  file: string;
}

function planSheet(incident: Incident, samples: FrameSample[], info: VideoInfo, outDir: string): SheetPlan {
  const first = samples[0]!.frame;
  const last = samples[samples.length - 1]!.frame;
  // Show the whole incident (at most 9 frames, centred on the worst frame), padded to 7 for context.
  let [a, b] = incident.range;
  if (b - a + 1 > 9) {
    a = Math.min(Math.max(incident.frame - 4, a), b - 8);
    b = a + 8;
  }
  while (b - a + 1 < 7) {
    a--;
    if (b - a + 1 < 7) b++;
  }
  a = Math.max(first, a);
  b = Math.min(last, b);
  const frames: number[] = [];
  for (let f = a; f <= b; f++) frames.push(f);

  let box: [number, number, number, number] | null = null;
  for (const s of samples) {
    if (s.frame < a || s.frame > b || !s.changeBox) continue;
    box = box
      ? [Math.min(box[0], s.changeBox[0]), Math.min(box[1], s.changeBox[1]), Math.max(box[2], s.changeBox[2]), Math.max(box[3], s.changeBox[3])]
      : [...s.changeBox];
  }
  let [x0, y0, x1, y1] = box ?? [0, 0, info.width, info.height];
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
  x0 -= pad;
  y0 -= pad;
  x1 += pad;
  y1 += pad;
  // Keep the zoom between portrait 9:16 and landscape 16:9 so cells stay readable.
  const aspect = (x1 - x0) / Math.max(1, y1 - y0);
  if (aspect < 9 / 16) {
    const grow = ((y1 - y0) * (9 / 16) - (x1 - x0)) / 2;
    x0 -= grow;
    x1 += grow;
  } else if (aspect > 16 / 9) {
    const grow = ((x1 - x0) * (9 / 16) - (y1 - y0)) / 2;
    y0 -= grow;
    y1 += grow;
  }
  const shiftInto = (lo: number, hi: number, max: number): [number, number] => {
    const size = Math.min(hi - lo, max);
    const start = Math.max(0, Math.min(lo, max - size));
    return [start, start + size];
  };
  [x0, x1] = shiftInto(x0, x1, info.width);
  [y0, y1] = shiftInto(y0, y1, info.height);
  const file = path.join(outDir, `incident-${String(incident.id).padStart(2, '0')}-f${incident.frame}.png`);
  return { incident, frames, zoom: [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)], file };
}

async function renderSheets(input: string, info: VideoInfo, plans: SheetPlan[], samples: FrameSample[]): Promise<void> {
  if (!plans.length) return;
  const needed = new Set<number>();
  for (const plan of plans) for (const f of [plan.frames[0]! - 1, ...plan.frames]) if (f >= 0) needed.add(f);
  const order = [...needed].sort((a, b) => a - b);
  const maxCells = Math.max(...plans.map((p) => p.frames.length));
  const cellW = Math.min(300, Math.floor(1980 / maxCells));
  const cellH = Math.round((cellW * info.height) / info.width);
  const zoomSize = (plan: SheetPlan) => {
    const [x0, y0, x1, y1] = plan.zoom;
    return { w: cellW, h: Math.round((cellW * (y1 - y0)) / (x1 - x0)) };
  };

  const thumbs = new Map<number, RgbImage>();
  const zooms = new Map<string, RgbImage>();
  const select = order.map((f) => `eq(n,${f})`).join('+');
  const args = ['-i', input, '-vf', `select='${select}'`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
  let k = 0;
  for await (const buf of rawFrames(args, info.width * info.height * 3)) {
    const f = order[k++];
    if (f === undefined) break;
    const full: RgbImage = { w: info.width, h: info.height, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.length) };
    thumbs.set(f, resample(full, [0, 0, info.width, info.height], cellW, cellH));
    for (const [index, plan] of plans.entries()) {
      if (f < plan.frames[0]! - 1 || f > plan.frames[plan.frames.length - 1]!) continue;
      const size = zoomSize(plan);
      zooms.set(`${index}:${f}`, resample(full, plan.zoom, size.w, size.h));
    }
  }

  const byFrame = new Map(samples.map((s) => [s.frame, s]));
  for (const [index, plan] of plans.entries()) {
    const { incident } = plan;
    const zoom = zoomSize(plan);
    const gap = 6;
    const headerH = 34 + incident.events.length * 20;
    const W = plan.frames.length * (cellW + gap) + gap;
    const rowLabelH = 22;
    const H = headerH + (cellH + rowLabelH) + 2 * (zoom.h + rowLabelH) + 30;
    const c = new Canvas(W, H, [24, 26, 32]);
    const top = incident.events.reduce((a, b) => (b.score > a.score ? b : a));
    const where = incident.beatBoundary ? `  [beat cut ${incident.beatBoundary}]` : incident.beat ? `  [${incident.beat}]` : '';
    c.text(gap, 8, `#${incident.id}  ${incident.severity}  frames ${incident.range[0]}-${incident.range[1]}${where}`, colorOf(top.type), 2);
    incident.events.forEach((e, i) => {
      c.rect(gap, 34 + i * 20, 12, 12, colorOf(e.type));
      c.text(gap + 20, 34 + i * 20, `${e.type} f${e.frame} x${e.score.toFixed(1)}: ${e.detail}`.slice(0, Math.floor((W - gap - 28) / 12)), [230, 232, 238], 2);
    });
    const rows = [
      { y: headerH, h: cellH, label: 'full frame' },
      { y: headerH + cellH + rowLabelH, h: zoom.h, label: 'zoom on moving area' },
      { y: headerH + cellH + zoom.h + 2 * rowLabelH, h: zoom.h, label: 'changed since previous frame' },
    ];
    plan.frames.forEach((f, col) => {
      const x = gap + col * (cellW + gap);
      const keyEvent = incident.events.find((e) => e.frame === f);
      const s = byFrame.get(f);
      const thumb = thumbs.get(f);
      const z = zooms.get(`${index}:${f}`);
      const zPrev = zooms.get(`${index}:${f - 1}`);
      if (thumb) c.blit(thumb, x, rows[0]!.y);
      if (z) c.blit(z, x, rows[1]!.y);
      if (z && zPrev) c.blit(diffHeat(z, zPrev), x, rows[2]!.y);
      if (keyEvent) for (const row of rows) c.frame(x, row.y, cellW, row.h, colorOf(keyEvent.type), 3);
      c.label(x + 2, rows[0]!.y + 2, `f${f}`, [255, 255, 255], [0, 0, 0], 2);
      if (s) c.text(x + 2, rows[0]!.y + cellH + 4, `${s.motion === null ? '?' : fmt(s.motion)} px/f  d${s.diff.toFixed(1)}`, [200, 205, 215], 2);
    });
    for (const row of rows.slice(1)) c.text(gap, row.y + row.h + 4, row.label, [140, 145, 160], 2);
    await c.save(plan.file);
  }
}

/** Streams fixed-size raw frames from an ffmpeg invocation writing rawvideo to stdout. */
async function* rawFrames(args: string[], frameBytes: number): AsyncGenerator<Buffer> {
  const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-8000)));
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve(code));
  });
  let pending: Buffer = Buffer.alloc(0);
  for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= frameBytes) {
      yield Buffer.from(pending.subarray(0, frameBytes));
      pending = pending.subarray(frameBytes);
    }
  }
  const code = await exited;
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}:\n${stderr.trim()}`);
}

export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
}

async function analyzeVideo(input: string, info: VideoInfo, from: number, to: number): Promise<FrameSample[]> {
  const longSide = Math.max(info.width, info.height);
  const aw = Math.round((info.width * ANALYSIS_LONG_SIDE) / longSide / 2) * 2;
  const ah = Math.round((info.height * ANALYSIS_LONG_SIDE) / longSide / 2) * 2;
  const decodeFrom = Math.max(0, from - 1);
  const meter = new MotionMeter(aw, ah, info.width);
  const samples: FrameSample[] = [];
  const args = [
    '-i',
    input,
    '-vf',
    `trim=start_frame=${decodeFrom}:end_frame=${to + 1},scale=${aw}:${ah}:flags=area,format=gray`,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    'pipe:1',
  ];
  let n = decodeFrom;
  for await (const buf of rawFrames(args, aw * ah)) {
    const sample = meter.push(n, new Uint8Array(buf.buffer, buf.byteOffset, buf.length));
    if (n >= from) samples.push(sample);
    n++;
  }
  return samples;
}

/** Beat spans from the render's sibling manifest.json, in output frames; empty when there is none. */
async function loadBeats(videoPath: string): Promise<BeatSpan[]> {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(path.dirname(videoPath), 'manifest.json'), 'utf8')) as Partial<RenderManifest>;
    return (manifest.beats ?? []).flatMap((beat) => (beat.outputRange ? [{ id: beat.id, start: beat.outputRange[0], end: beat.outputRange[1] }] : []));
  } catch {
    return [];
  }
}

const round = (value: number, digits = 3) => Number(value.toFixed(digits));

const USAGE = `Frame-by-frame motion smoothness QC for a rendered video: flags pops, hard starts/stops
(missing ease-in/out, especially into and out of holds), stutter, and jerky velocity.

Usage:
  npx tsx scripts/motion-qc.ts <video.mp4> [--from <frame>] [--to <frame>] [--out <dir>]

Options:
  --from <frame>   First frame to analyze (0-based, default 0)
  --to <frame>     Last frame to analyze, inclusive (default: last frame)
  --out <dir>      Output folder (default: cache/qc/motion-qc/<video-name>/)
  -h, --help       Show this help

Writes report.json (per-frame series + events), chart.png, and incident-NN-f<frame>.png contact
sheets. Exits 1 when any major incident is found.`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      out: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const input = positionals[0];
  if (!input || positionals.length > 1) {
    console.error(`Expected exactly one video path.\n\n${USAGE}`);
    return 2;
  }
  const inputAbs = path.resolve(input);
  const probe = await probeMedia(inputAbs);
  if (probe.kind !== 'video' || !probe.width || !probe.height || !probe.fps || !probe.frameCount) {
    console.error(`${input} is not a readable video (${probe.kind}).`);
    return 2;
  }
  const info: VideoInfo = { width: probe.width, height: probe.height, fps: probe.fps, frameCount: probe.frameCount };
  const from = values.from === undefined ? 0 : Number(values.from);
  const to = values.to === undefined ? info.frameCount - 1 : Number(values.to);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from) {
    console.error(`--from/--to expect frame numbers with 0 <= from <= to (got ${values.from ?? 0}..${values.to ?? 'end'}).`);
    return 2;
  }
  const outDir = path.resolve(values.out ?? path.join('cache', 'qc', 'motion-qc', path.parse(inputAbs).name));
  await fs.mkdir(outDir, { recursive: true });

  const started = Date.now();
  const samples = await analyzeVideo(inputAbs, info, from, Math.min(to, info.frameCount - 1));
  if (samples.length < 3) {
    console.error(`Only ${samples.length} frame(s) decoded in ${from}..${to}; need at least 3.`);
    return 2;
  }
  const analyzeSec = (Date.now() - started) / 1000;
  const pxScale = Math.min(info.width, info.height) / 1080;
  const detection = detectEvents(samples, DEFAULT_THRESHOLDS, pxScale);
  const beats = await loadBeats(inputAbs);
  const incidents = groupIncidents(detection.events);
  for (const incident of incidents) {
    incident.beat = beats.find((b) => incident.frame >= b.start && incident.frame < b.end)?.id;
    const next = beats.findIndex((b, i) => i > 0 && b.start >= incident.range[0] && b.start <= incident.range[1]);
    if (next > 0) incident.beatBoundary = `${beats[next - 1]!.id} -> ${beats[next]!.id}`;
  }

  for (const name of await fs.readdir(outDir)) {
    if (/^incident-\d+-f\d+\.png$/.test(name)) await fs.rm(path.join(outDir, name));
  }
  const plans = incidents.map((incident) => planSheet(incident, samples, info, outDir));
  for (const plan of plans) plan.incident.sheet = path.basename(plan.file);
  await renderSheets(inputAbs, info, plans, samples);
  const name = path.parse(inputAbs).name;
  const first = samples[0]!.frame;
  const last = samples[samples.length - 1]!.frame;
  const count = (severity: Severity) => incidents.filter((i) => i.severity === severity).length;
  const tally = `${incidents.length} incident${incidents.length === 1 ? '' : 's'} (${count('major')} major, ${count('moderate')} moderate, ${count('minor')} minor)`;
  await renderChart(path.join(outDir, 'chart.png'), {
    title: `${name}  frames ${first}-${last} @ ${info.fps} fps  ${tally}`,
    samples,
    detection,
    incidents,
    beats,
    fps: info.fps,
  });

  const report = {
    tool: 'motion-qc',
    input: inputAbs,
    video: info,
    range: [first, last],
    analysis: { longSide: ANALYSIS_LONG_SIDE, block: BLOCK, seconds: round(analyzeSec, 2), pxScale: round(pxScale, 4) },
    thresholds: DEFAULT_THRESHOLDS,
    beats,
    holds: detection.holds,
    cuts: detection.cuts,
    incidents,
    events: detection.events,
    samples: samples.map((s) => ({
      ...s,
      diff: round(s.diff),
      residual: round(s.residual),
      motion: s.motion === null ? null : round(s.motion, 2),
      motionP90: round(s.motionP90, 2),
      energy: round(s.energy, 2),
      activeFrac: round(s.activeFrac),
      unexplainedFrac: round(s.unexplainedFrac),
      changedFrac: round(s.changedFrac),
    })),
  };
  await fs.writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));

  console.log(`motion-qc: ${name}: frames ${first}-${last} @ ${info.fps} fps, ${info.width}x${info.height}, analyzed in ${analyzeSec.toFixed(1)}s`);
  console.log(`  ${detection.holds.length} holds, ${detection.cuts.length} full-frame cuts${detection.cuts.length ? ` (${detection.cuts.map((c) => c.frame).join(', ')})` : ''}; ${tally}`);
  const shown = incidents.length > 12 ? [...incidents].sort((a, b) => b.score - a.score).slice(0, 12).sort((a, b) => a.id - b.id) : incidents;
  for (const incident of shown) {
    const where = incident.beatBoundary ? ` [beat cut ${incident.beatBoundary}]` : incident.beat ? ` [${incident.beat}]` : '';
    console.log(`  #${incident.id} f${incident.frame} (${incident.range[0]}-${incident.range[1]}) ${incident.severity.toUpperCase()}${where}`);
    for (const e of incident.events) console.log(`      ${e.type} x${e.score.toFixed(1)}: ${e.detail}`);
  }
  if (shown.length < incidents.length) console.log(`  ...and ${incidents.length - shown.length} more minor/moderate incidents in report.json`);
  const shownDir = path.relative(process.cwd(), outDir);
  console.log(`  -> ${shownDir.startsWith('..') ? outDir : shownDir}/ (report.json, chart.png, ${plans.length} contact sheet${plans.length === 1 ? '' : 's'})`);
  return count('major') > 0 ? 1 : 0;
}

function samePath(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    return realpathSync(path.resolve(a)) === realpathSync(path.resolve(b));
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

if (samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
