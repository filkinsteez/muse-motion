import { describe, expect, it } from 'vitest';
import { hermiteAt, monotoneCubic, pchipSlopes } from './spline';

const slopeAt = (f: (x: number) => number, x: number, side: -1 | 1, h = 1e-6) => (side > 0 ? f(x + h) - f(x) : f(x) - f(x - h)) / h;

describe('monotoneCubic', () => {
  it('passes through every knot and clamps outside them', () => {
    const xs = [0, 0.3, 0.55, 1];
    const ys = [10, 40, 45, 90];
    const f = monotoneCubic(xs, ys);
    xs.forEach((x, i) => expect(f(x)).toBeCloseTo(ys[i]!, 12));
    expect(f(-1)).toBe(10);
    expect(f(2)).toBe(90);
  });

  it('reproduces collinear data exactly, even with uneven knot spacing', () => {
    const f = monotoneCubic([0, 0.2, 0.7, 1], [0, 20, 70, 100]);
    for (let i = 0; i <= 100; i++) expect(f(i / 100)).toBeCloseTo(i, 9);
  });

  it('never overshoots and is C1 at interior knots', () => {
    const xs = [0, 0.25, 0.6, 1];
    const ys = [0, 80, 95, 100];
    const f = monotoneCubic(xs, ys);
    let prev = -Infinity;
    for (let i = 0; i <= 1000; i++) {
      const v = f(i / 1000);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(v).toBeLessThanOrEqual(100 + 1e-9);
      prev = v;
    }
    for (const x of [0.25, 0.6]) {
      const left = slopeAt(f, x, -1);
      const right = slopeAt(f, x, 1);
      expect(Math.abs(left - right)).toBeLessThan(1e-3 * Math.max(1, Math.abs(left)));
      expect(right).toBeGreaterThan(0);
    }
  });

  it('gives zero slope where the data turns around and stays exactly flat across a held span', () => {
    const turn = pchipSlopes([0, 1, 2], [0, 10, 0]);
    expect(turn[1]).toBe(0);
    const f = monotoneCubic([0, 1, 2, 3], [0, 10, 10, 20]);
    for (let i = 0; i <= 20; i++) expect(f(1 + i / 20)).toBeCloseTo(10, 12);
  });

  it('is a straight line between two knots', () => {
    const slopes = pchipSlopes([2, 4], [1, 5]);
    expect(slopes).toEqual([2, 2]);
    expect(hermiteAt([2, 4], [1, 5], slopes, 3)).toBeCloseTo(3, 12);
  });
});
