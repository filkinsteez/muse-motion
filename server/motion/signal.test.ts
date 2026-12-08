import { describe, expect, it } from 'vitest';
import { aboveBaseline, detectOnsets, gaussianSmooth, normalizeTrack, percentile, rollingPercentile } from './signal';

/** 0 until `start`, a linear rise to `height` over `rise` frames, a hold, then a fall. */
function bump(length: number, start: number, height = 1, rise = 4, hold = 4, fall = 6): number[] {
  return Array.from({ length }, (_, t) => {
    if (t < start) return 0;
    if (t < start + rise) return (height * (t - start + 1)) / rise;
    if (t < start + rise + hold) return height;
    if (t < start + rise + hold + fall) return height * (1 - (t - start - rise - hold + 1) / fall);
    return 0;
  });
}

const add = (...tracks: number[][]) => tracks[0]!.map((_, i) => tracks.reduce((s, t) => s + t[i]!, 0));

describe('signal helpers', () => {
  it('computes percentiles with interpolation', () => {
    expect(percentile([3, 1, 2, 4], 0.5)).toBeCloseTo(2.5);
    expect(percentile([5], 0.9)).toBe(5);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('rolls a percentile over a shrinking window', () => {
    expect(rollingPercentile([0, 10, 0, 0, 0], 1, 0.5)).toEqual([5, 0, 0, 0, 0]);
  });

  it('smooths without shifting or scaling a constant signal', () => {
    expect(gaussianSmooth([2, 2, 2, 2], 1.5).every((v) => Math.abs(v - 2) < 1e-9)).toBe(true);
    const s = gaussianSmooth(bump(60, 20), 1.25);
    expect(s.indexOf(Math.max(...s))).toBeGreaterThanOrEqual(23);
    expect(s.indexOf(Math.max(...s))).toBeLessThanOrEqual(27);
  });

  it('removes a steady offset but keeps bursts', () => {
    const typing = Array.from({ length: 120 }, (_, t) => 3 + 0.1 * Math.sin(t));
    const out = aboveBaseline(add(typing, bump(120, 60, 2)), 36, 0.3);
    expect(Math.max(...out.slice(0, 55))).toBeLessThan(0.3);
    expect(Math.max(...out.slice(60, 75))).toBeGreaterThan(1.7);
  });

  it("doesn't inflate a nearly still track to full scale", () => {
    const quiet = bump(120, 50, 0.1);
    expect(Math.max(...normalizeTrack(quiet, { baselineRadius: 36, baselineQ: 0.3, scaleQ: 0.98, minScale: 0.6 }).values)).toBeLessThan(0.2);
    const loud = bump(120, 50, 3);
    expect(Math.max(...normalizeTrack(loud, { baselineRadius: 36, baselineQ: 0.3, scaleQ: 0.98, minScale: 0.6 }).values)).toBe(1);
  });
});

describe('detectOnsets', () => {
  it('finds the start of a rise, not the threshold crossing', () => {
    const onsets = detectOnsets(gaussianSmooth(bump(80, 30), 1.25));
    expect(onsets).toHaveLength(1);
    expect(Math.abs(onsets[0]!.frame - 30)).toBeLessThanOrEqual(1);
    expect(onsets[0]!.strength).toBeGreaterThan(0.9);
  });

  it('places the onset on the unsmoothed track when given one', () => {
    const sharp = bump(80, 30, 1, 2);
    const onsets = detectOnsets(gaussianSmooth(sharp, 1.25), {}, sharp);
    expect(onsets.map((o) => o.frame)).toEqual([30]);
  });

  it('separates reactions with a dip between them and merges ones closer than the minimum spacing', () => {
    const two = detectOnsets(add(bump(120, 20), bump(120, 60, 0.7)));
    expect(two.map((o) => o.frame)).toEqual([20, 60]);
    expect(two[1]!.strength).toBeCloseTo(0.7, 1);
    const close = detectOnsets(add(bump(120, 20, 0.6, 2, 1, 2), bump(120, 26, 1, 2, 2, 4)));
    expect(close).toHaveLength(1);
    expect(close[0]!.frame).toBe(20);
    expect(close[0]!.strength).toBeCloseTo(1, 1);
  });

  it('ignores wiggles below the thresholds and small rises from a raised level', () => {
    const noise = Array.from({ length: 100 }, (_, t) => 0.1 + 0.08 * Math.sin(t * 1.7));
    expect(detectOnsets(noise)).toEqual([]);
    const plateau = Array.from({ length: 100 }, (_, t) => (t < 40 ? 0.3 : 0.45));
    expect(detectOnsets(plateau)).toEqual([]);
  });

  it('reports a reaction still going at the end of the clip', () => {
    const onsets = detectOnsets(bump(40, 30, 1, 4, 20));
    expect(onsets).toHaveLength(1);
    expect(onsets[0]!.endFrame).toBe(40);
  });
});
