// Pure 1-D signal helpers for motion tracks: baselines, normalization, smoothing, and reaction onsets.

export function percentile(values: ArrayLike<number>, q: number): number {
  const sorted = Array.from(values)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const pos = Math.min(1, Math.max(0, q)) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Percentile `q` over a centered window of ±radius samples (shrinks at the edges). */
export function rollingPercentile(values: ArrayLike<number>, radius: number, q: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const window: number[] = [];
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k++) window.push(values[k]!);
    out.push(percentile(window, q));
  }
  return out;
}

/** Gaussian blur with edge clamping; sigma in samples (0 returns a copy). */
export function gaussianSmooth(values: ArrayLike<number>, sigma: number): number[] {
  if (!(sigma > 0)) return Array.from(values);
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel: number[] = [];
  for (let k = -radius; k <= radius; k++) kernel.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sum = kernel.reduce((s, v) => s + v, 0);
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = Math.min(values.length - 1, Math.max(0, i + k));
      acc += values[j]! * kernel[k + radius]!;
    }
    out.push(acc / sum);
  }
  return out;
}

/** Energy above a rolling low-percentile baseline, so steady activity (typing hands, idle sway) reads as zero. */
export function aboveBaseline(values: ArrayLike<number>, radius: number, q: number): number[] {
  const baseline = rollingPercentile(values, radius, q);
  return Array.from(values, (v, i) => Math.max(0, v - baseline[i]!));
}

export interface NormalizeOptions {
  /** Baseline window, ± samples. */
  baselineRadius: number;
  /** Baseline percentile (low, so bursts don't lift it). */
  baselineQ: number;
  /** Percentile of the excess that maps to 1. */
  scaleQ: number;
  /** Lower bound for the scale, in raw units, so a nearly still track isn't blown up into fake reactions. */
  minScale: number;
}

/** 0..1 against the track's own rolling baseline and robust peak level. */
export function normalizeTrack(raw: ArrayLike<number>, opts: NormalizeOptions): { values: number[]; scale: number } {
  const excess = aboveBaseline(raw, opts.baselineRadius, opts.baselineQ);
  const scale = Math.max(opts.minScale, percentile(excess, opts.scaleQ));
  return { values: excess.map((v) => Math.min(1, v / scale)), scale };
}

export interface OnsetOptions {
  /** Enter a reaction when the track reaches this level… */
  hi: number;
  /** …and has risen at least this much from the lowest point since the last reaction. */
  minRise: number;
  /** Leave it below max(lo, exitRatio × the reaction's peak). */
  lo: number;
  exitRatio: number;
  /** Onsets closer than this merge into the earlier one (keeping the larger strength). */
  minSpacing: number;
  /** The onset is where the rise first reaches this fraction of its height (compensates for smoothing spread). */
  risePoint: number;
}

export const DEFAULT_ONSET_OPTIONS: OnsetOptions = { hi: 0.35, minRise: 0.2, lo: 0.15, exitRatio: 0.5, minSpacing: 10, risePoint: 0.2 };

export interface Onset {
  frame: number;
  peakFrame: number;
  /** Exclusive end of the active segment. */
  endFrame: number;
  /** Rise height (peak − level at the start of the rise), 0..1 on a normalized track. */
  strength: number;
}

/**
 * Rises above baseline with hysteresis on a smoothed, normalized track. Pass the unsmoothed track as `sharp` to place
 * each onset on it (smoothing spreads a rise into the frames before the movement starts).
 */
export function detectOnsets(track: ArrayLike<number>, options: Partial<OnsetOptions> = {}, sharp?: ArrayLike<number>): Onset[] {
  const o = { ...DEFAULT_ONSET_OPTIONS, ...options };
  const n = track.length;
  const raw: Onset[] = [];
  let active = false;
  let riseStart = 0;
  let crossing = 0;
  let peak = 0;
  let peakFrame = 0;
  let minSince = Infinity;
  let minFrame = 0;

  const finish = (end: number) => {
    const base = track[riseStart]!;
    const height = peak - base;
    const target = base + o.risePoint * height;
    const placeOn = sharp && sharp.length === n ? sharp : track;
    let frame = crossing;
    for (let f = riseStart; f <= crossing; f++) {
      if (placeOn[f]! >= target) {
        frame = f;
        break;
      }
    }
    raw.push({ frame, peakFrame, endFrame: end, strength: Math.max(0, Math.min(1, height)) });
  };

  for (let t = 0; t < n; t++) {
    const v = track[t]!;
    if (!active) {
      if (v < minSince) {
        minSince = v;
        minFrame = t;
      }
      if (v >= o.hi && v - minSince >= o.minRise) {
        active = true;
        crossing = t;
        let k = t;
        while (k > minFrame && track[k - 1]! <= track[k]! + 1e-3) k--;
        riseStart = k;
        peak = v;
        peakFrame = t;
      }
    } else {
      if (v > peak) {
        peak = v;
        peakFrame = t;
      }
      if (v < Math.max(o.lo, o.exitRatio * peak)) {
        finish(t);
        active = false;
        minSince = v;
        minFrame = t;
      }
    }
  }
  if (active) finish(n);

  const merged: Onset[] = [];
  for (const onset of raw) {
    const prev = merged[merged.length - 1];
    if (prev && onset.frame - prev.frame < o.minSpacing) {
      if (onset.strength > prev.strength) {
        prev.strength = onset.strength;
        prev.peakFrame = onset.peakFrame;
      }
      prev.endFrame = Math.max(prev.endFrame, onset.endFrame);
    } else {
      merged.push({ ...onset });
    }
  }
  return merged;
}
