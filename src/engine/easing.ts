import type { CubicBezierEasing, Easing, EasingPreset } from './schema';

/**
 * CSS-style `cubic-bezier(x1, y1, x2, y2)` timing curve (x1, x2 in [0, 1]), pinned to 0 and 1 at the ends.
 * Solves x(s) = t by Newton-Raphson with a bisection fallback, so it stays exact on flat-start curves.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const x = (s: number) => ((ax * s + bx) * s + cx) * s;
  const dx = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  const y = (s: number) => ((ay * s + by) * s + cy) * s;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) {
      const err = x(s) - t;
      if (Math.abs(err) < 1e-12) return y(s);
      const slope = dx(s);
      if (Math.abs(slope) < 1e-9) break;
      s -= err / slope;
    }
    let lo = 0;
    let hi = 1;
    s = t;
    for (let i = 0; i < 60 && hi - lo > 1e-12; i++) {
      if (x(s) < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return y(s);
  };
}

export const EASINGS: Record<EasingPreset, (t: number) => number> = {
  linear: (t) => t,
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeInOutSine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
  // Camera glide: leaves rest ~2.7x more gently than easeInOutSine and lands ~1.8x softer, peaking at t ≈ 0.55.
  easeInOutSoft: cubicBezier(0.6, 0, 0.5, 1),
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5),
  easeOutExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

/** Control points `(x1, y1, x2, y2)` of a cubic-bezier timing curve. */
export type CubicBezierPoints = readonly [x1: number, y1: number, x2: number, y2: number];

/** How far a custom curve's control points may overshoot below 0 and above 1 (CSS back curves reach about -0.6..1.6). */
export const CUBIC_BEZIER_Y_RANGE = { min: -1, max: 2 } as const;

/** Shape of a `cubic-bezier(x1, y1, x2, y2)` string with four plain decimal numbers. */
export const CUBIC_BEZIER_PATTERN = /^cubic-bezier\(\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*,\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*,\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*,\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*\)$/;

/** The control points of a valid `cubic-bezier(...)` string (x in [0, 1], y within `CUBIC_BEZIER_Y_RANGE`), else null. */
export function parseCubicBezier(value: string): CubicBezierPoints | null {
  const m = CUBIC_BEZIER_PATTERN.exec(value);
  if (!m) return null;
  const [x1, y1, x2, y2] = [m[1], m[2], m[3], m[4]].map(Number) as [number, number, number, number];
  const inX = (v: number) => v >= 0 && v <= 1;
  const inY = (v: number) => v >= CUBIC_BEZIER_Y_RANGE.min && v <= CUBIC_BEZIER_Y_RANGE.max;
  return inX(x1) && inX(x2) && inY(y1) && inY(y2) ? [x1, y1, x2, y2] : null;
}

export function isCubicBezierEasing(value: unknown): value is CubicBezierEasing {
  return typeof value === 'string' && parseCubicBezier(value) !== null;
}

export function isEasingPreset(value: unknown): value is EasingPreset {
  return typeof value === 'string' && Object.hasOwn(EASINGS, value);
}

export function isEasing(value: unknown): value is Easing {
  return isEasingPreset(value) || isCubicBezierEasing(value);
}

const round2 = (v: number) => Math.round(v * 100) / 100 + 0;

/**
 * Canonical stored form of a custom curve, `cubic-bezier(0.6, 0, 0.5, 1)`: x clamped to [0, 1] and y to
 * `CUBIC_BEZIER_Y_RANGE`, every value rounded to 0.01.
 */
export function formatCubicBezier([x1, y1, x2, y2]: CubicBezierPoints): CubicBezierEasing {
  const x = (v: number) => round2(clamp(v, 0, 1));
  const y = (v: number) => round2(clamp(v, CUBIC_BEZIER_Y_RANGE.min, CUBIC_BEZIER_Y_RANGE.max));
  return `cubic-bezier(${x(x1)}, ${y(y1)}, ${x(x2)}, ${y(y2)})`;
}

/**
 * Cubic-bezier shape of every preset: exact for linear and easeInOutSoft, the standard CSS fit for the rest. Editing
 * a preset's handles starts from this shape.
 */
export const EASING_PRESET_BEZIERS: Record<EasingPreset, CubicBezierPoints> = {
  linear: [0, 0, 1, 1],
  easeInCubic: [0.32, 0, 0.67, 0],
  easeOutCubic: [0.33, 1, 0.68, 1],
  easeInOutCubic: [0.65, 0, 0.35, 1],
  easeInOutSine: [0.37, 0, 0.63, 1],
  easeInOutSoft: [0.6, 0, 0.5, 1],
  easeOutQuint: [0.22, 1, 0.36, 1],
  easeOutExpo: [0.16, 1, 0.3, 1],
};

/** Control points of a custom curve, or the bezier shape of a preset. */
export function easingBezier(easing: Easing): CubicBezierPoints {
  if (isEasingPreset(easing)) return EASING_PRESET_BEZIERS[easing];
  const points = parseCubicBezier(easing);
  if (!points) throw new Error(`Unknown easing: ${easing}`);
  return points;
}

const CUSTOM_CACHE_LIMIT = 256;
const customEasings = new Map<string, (t: number) => number>();

/** The timing function of a preset or a custom `cubic-bezier(...)` curve. Throws on an unknown easing. */
export function resolveEasing(easing: Easing): (t: number) => number {
  if (isEasingPreset(easing)) return EASINGS[easing];
  let fn = customEasings.get(easing);
  if (!fn) {
    const [x1, y1, x2, y2] = easingBezier(easing);
    fn = cubicBezier(x1, y1, x2, y2);
    if (customEasings.size >= CUSTOM_CACHE_LIMIT) customEasings.clear();
    customEasings.set(easing, fn);
  }
  return fn;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Eased 0..1 progress of `frame` through [start, start + duration], clamped. */
export function progress(frame: number, start: number, duration: number, easing: Easing = 'linear'): number {
  if (duration <= 0) return frame >= start ? 1 : 0;
  return resolveEasing(easing)(clamp((frame - start) / duration, 0, 1));
}

/** Maps frame from input to output range. `clamp` defaults to true. */
export function interpolate(
  frame: number,
  input: [number, number],
  output: [number, number],
  opts: { easing?: Easing; clamp?: boolean } = {},
): number {
  const [i0, i1] = input;
  const [o0, o1] = output;
  if (i1 === i0) return frame >= i1 ? o1 : o0;
  let t = (frame - i0) / (i1 - i0);
  if (opts.clamp !== false) t = clamp(t, 0, 1);
  return o0 + (o1 - o0) * resolveEasing(opts.easing ?? 'linear')(t);
}

/** Deterministic 0..1 (exclusive) from a string seed: FNV-1a with a murmur3 finalizer. */
export function hash01(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
