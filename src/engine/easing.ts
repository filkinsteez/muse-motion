import type { Easing } from './schema';

export const EASINGS: Record<Easing, (t: number) => number> = {
  linear: (t) => t,
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5),
  easeOutExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Eased 0..1 progress of `frame` through [start, start + duration], clamped. */
export function progress(frame: number, start: number, duration: number, easing: Easing = 'linear'): number {
  if (duration <= 0) return frame >= start ? 1 : 0;
  return EASINGS[easing](clamp((frame - start) / duration, 0, 1));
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
  return o0 + (o1 - o0) * EASINGS[opts.easing ?? 'linear'](t);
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
