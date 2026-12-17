import { clamp, EASINGS, resolveEasing } from '../../engine/easing';
import type { Easing, EasingPreset } from '../../engine/schema';

export interface PlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Maps time (0..1, left to right) and progress (bottom to top) into a plot rect, in SVG user units, and back. */
export interface EasingPlot {
  x: (t: number) => number;
  y: (progress: number) => number;
  time: (x: number) => number;
  progress: (y: number) => number;
}

const REGISTERED = Object.keys(EASINGS) as EasingPreset[];

function range(steps: number): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => i / steps);
}

/** Lowest and highest progress any registered easing reaches, so overshooting curves still fit every graph. */
export const EASING_PROGRESS_RANGE: { min: number; max: number } = (() => {
  let min = 0;
  let max = 1;
  for (const easing of REGISTERED) {
    for (const t of range(200)) {
      const v = EASINGS[easing](t);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  return { min, max };
})();

/** A registered preset (one of the picker's options), as opposed to a custom curve. */
export function isEasingPreset(key: unknown): key is EasingPreset {
  return typeof key === 'string' && Object.hasOwn(EASINGS, key);
}

/** The function a graph samples: a preset's registry entry, or the custom curve's solver. */
function timing(easing: Easing): (t: number) => number {
  return isEasingPreset(easing) ? EASINGS[easing] : resolveEasing(easing);
}

export const CUSTOM_EASING_LABEL = 'Custom';

/** `easeInOutCubic` → `Ease in-out cubic`; any `cubic-bezier(...)` → `Custom`. */
export function easingLabel(easing: Easing): string {
  if (!isEasingPreset(easing)) return CUSTOM_EASING_LABEL;
  const words = easing
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bin out\b/, 'in-out');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Mean progress over the move (area under the curve): high when most of the travel happens early. */
function frontLoad(easing: EasingPreset): number {
  const n = 200;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += EASINGS[easing]((i + 0.5) / n);
  return Math.round((sum / n) * 1000) / 1000;
}

/**
 * Every registered easing, from the snappiest start (most of the move done early) to the gentlest start,
 * with linear last as the reference. Ties keep registry order.
 */
export const EASING_IDS: readonly EasingPreset[] = [
  ...REGISTERED.filter((e) => e !== 'linear').sort((a, b) => frontLoad(b) - frontLoad(a)),
  ...REGISTERED.filter((e) => e === 'linear'),
];

export function easingPlot(rect: PlotRect): EasingPlot {
  const { min, max } = EASING_PROGRESS_RANGE;
  return {
    x: (t) => rect.x + t * rect.width,
    y: (progress) => rect.y + ((max - progress) / (max - min)) * rect.height,
    time: (x) => (x - rect.x) / rect.width,
    progress: (y) => max - ((y - rect.y) / rect.height) * (max - min),
  };
}

/** A point in curve units: time (0..1) and progress. */
export interface CurvePoint {
  t: number;
  p: number;
}

export interface CurveBounds {
  t: { min: number; max: number };
  p: { min: number; max: number };
}

/** Handles closer than this to their anchor (half the stored 0.01 precision) have no direction of their own. */
const ANCHOR_EPSILON = 0.005;

/**
 * Shift-drag for a bezier handle: the point on the straight line through `anchor` along `direction` nearest to
 * `target`, so the handle only lengthens or shortens. Distance is measured after `scale` (plot pixels per unit) so the
 * handle tracks the pointer as seen on screen. The handle stops where the line leaves `bounds` instead of sliding
 * along the edge, and a handle sitting on its anchor locks to the horizontal.
 */
export function constrainToLine(
  anchor: CurvePoint,
  direction: CurvePoint,
  target: CurvePoint,
  bounds: CurveBounds,
  scale: CurvePoint = { t: 1, p: 1 },
): CurvePoint {
  const u = Math.hypot(direction.t, direction.p) < ANCHOR_EPSILON ? { t: 1, p: 0 } : direction;
  const ut = u.t * scale.t;
  const up = u.p * scale.p;
  let s = ((target.t - anchor.t) * scale.t * ut + (target.p - anchor.p) * scale.p * up) / (ut * ut + up * up);
  let lo = -Infinity;
  let hi = Infinity;
  for (const axis of ['t', 'p'] as const) {
    if (u[axis] === 0) continue;
    const a = (bounds[axis].min - anchor[axis]) / u[axis];
    const b = (bounds[axis].max - anchor[axis]) / u[axis];
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
  }
  s = clamp(s, lo, hi);
  return { t: anchor.t + s * u.t, p: anchor.p + s * u.p };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path through the easing sampled at `samples` evenly spaced times. */
export function easingPath(easing: Easing, plot: EasingPlot, samples = 64): string {
  const fn = timing(easing);
  return range(samples)
    .map((t, i) => `${i ? 'L' : 'M'}${round2(plot.x(t))} ${round2(plot.y(fn(t)))}`)
    .join(' ');
}

/** CSS `linear()` timing function that replays the easing, so an animated dot moves with its real speed profile. */
export function easingTimingFunction(easing: Easing, samples = 48): string {
  const fn = timing(easing);
  return `linear(${range(samples)
    .map((t) => Math.round(fn(t) * 10000) / 10000)
    .join(', ')})`;
}
