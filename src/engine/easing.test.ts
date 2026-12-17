import { describe, expect, it } from 'vitest';
import {
  cubicBezier,
  EASING_PRESET_BEZIERS,
  EASINGS,
  easingBezier,
  formatCubicBezier,
  interpolate,
  isCubicBezierEasing,
  isEasing,
  parseCubicBezier,
  progress,
  resolveEasing,
} from './easing';
import { EASING_PRESETS, type Easing } from './schema';

const speedAt = (f: (t: number) => number, t: number, h = 1e-4) => (f(t + h) - f(t - h)) / (2 * h);

function peakSpeed(f: (t: number) => number): { speed: number; at: number } {
  let best = { speed: 0, at: 0 };
  for (let i = 1; i < 1000; i++) {
    const t = i / 1000;
    const speed = speedAt(f, t);
    if (speed > best.speed) best = { speed, at: t };
  }
  return best;
}

describe('easeInOutSine', () => {
  const sine = EASINGS.easeInOutSine;

  it('is symmetric and pinned at 0, 0.5 and 1', () => {
    expect(sine(0)).toBe(0);
    expect(sine(0.5)).toBeCloseTo(0.5, 12);
    expect(sine(1)).toBe(1);
    expect(sine(0.2) + sine(0.8)).toBeCloseTo(1, 12);
  });

  it('peaks at roughly half the speed of easeInOutCubic, so long camera moves stay gentle', () => {
    const h = 1e-4;
    const speed = (f: (t: number) => number) => (f(0.5 + h) - f(0.5 - h)) / (2 * h);
    expect(speed(sine)).toBeCloseTo(Math.PI / 2, 2);
    expect(speed(EASINGS.easeInOutCubic)).toBeCloseTo(3, 2);
  });
});

describe('cubicBezier', () => {
  it('is pinned at 0 and 1, monotone, and reduces to linear on the diagonal', () => {
    const diagonal = cubicBezier(0.25, 0.25, 0.75, 0.75);
    const f = cubicBezier(0.6, 0, 0.5, 1);
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    expect(f(-0.5)).toBe(0);
    expect(f(1.5)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 1000; i++) {
      const t = i / 1000;
      expect(diagonal(t)).toBeCloseTo(t, 9);
      expect(f(t)).toBeGreaterThanOrEqual(prev);
      prev = f(t);
    }
  });

  it('matches the standard CSS approximation of easeInOutSine', () => {
    const approx = cubicBezier(0.37, 0, 0.63, 1);
    for (let i = 0; i <= 20; i++) expect(Math.abs(approx(i / 20) - EASINGS.easeInOutSine(i / 20))).toBeLessThan(0.004);
  });

  it('solves overshooting curves: rises past 1 and dips below 0 where the handles do, still pinned at the ends', () => {
    const back = cubicBezier(0.34, 1.56, 0.64, 1);
    const anticipate = cubicBezier(0.36, -0.5, 0.66, 1);
    const samples = Array.from({ length: 1001 }, (_, i) => i / 1000);
    expect(Math.max(...samples.map(back))).toBeGreaterThan(1.05);
    expect(Math.min(...samples.map(anticipate))).toBeLessThan(-0.05);
    expect([back(0), back(1), anticipate(0), anticipate(1)]).toEqual([0, 1, 0, 1]);
  });

  it('lands on the curve itself at every corner of the handle range, including stalls where x(s) goes flat', () => {
    const bezier = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    for (const [x1, y1, x2, y2] of [
      [0, 0, 1, 1],
      [1, 0, 0, 1],
      [0, 1, 1, 0],
      [0.9, 0, 0.1, 1],
      [1, -1, 0, 2],
    ] as const) {
      const f = cubicBezier(x1, y1, x2, y2);
      for (let i = 1; i < 50; i++) {
        const s = i / 50;
        expect(f(bezier(x1, x2, s))).toBeCloseTo(bezier(y1, y2, s), 3);
      }
    }
  });
});

describe('custom cubic-bezier easings', () => {
  it('parses the CSS syntax with any spacing and rejects anything else', () => {
    expect(parseCubicBezier('cubic-bezier(0.6, 0, 0.5, 1)')).toEqual([0.6, 0, 0.5, 1]);
    expect(parseCubicBezier('cubic-bezier(.25,-0.5,  1 ,1.5)')).toEqual([0.25, -0.5, 1, 1.5]);
    expect(parseCubicBezier('cubic-bezier( 0 , 0 , 1 , 1 )')).toEqual([0, 0, 1, 1]);
    for (const bad of [
      'cubic-bezier(0.6, 0, 0.5)',
      'cubic-bezier(0.6, 0, 0.5, 1, 1)',
      'cubic-bezier(a, 0, 0.5, 1)',
      'cubic-bezier(1e-1, 0, 0.5, 1)',
      'Cubic-Bezier(0.6, 0, 0.5, 1)',
      ' cubic-bezier(0.6, 0, 0.5, 1)',
      'ease-in-out',
      '',
    ]) {
      expect(parseCubicBezier(bad), bad).toBeNull();
    }
  });

  it('keeps x within 0..1 (so time never runs backwards) and y within -1..2', () => {
    expect(isCubicBezierEasing('cubic-bezier(1, -1, 0, 2)')).toBe(true);
    for (const bad of ['cubic-bezier(-0.01, 0, 0.5, 1)', 'cubic-bezier(0.6, 0, 1.01, 1)', 'cubic-bezier(0.6, -1.01, 0.5, 1)', 'cubic-bezier(0.6, 0, 0.5, 2.01)']) {
      expect(isCubicBezierEasing(bad), bad).toBe(false);
    }
    expect(isCubicBezierEasing(42)).toBe(false);
  });

  it('formats a canonical string: 2 decimals, no trailing zeros or -0, clamped into range, and parses back', () => {
    expect(formatCubicBezier([0.6, 0, 0.5, 1])).toBe('cubic-bezier(0.6, 0, 0.5, 1)');
    expect(formatCubicBezier([0.333333, 1.004, 0.6789, -0.0001])).toBe('cubic-bezier(0.33, 1, 0.68, 0)');
    expect(formatCubicBezier([-0.2, -3, 1.4, 9])).toBe('cubic-bezier(0, -1, 1, 2)');
    const s = formatCubicBezier([0.123, -0.456, 0.789, 1.234]);
    expect(parseCubicBezier(s)).toEqual([0.12, -0.46, 0.79, 1.23]);
  });

  it('tells presets and custom curves apart from anything else', () => {
    for (const preset of EASING_PRESETS) expect(isEasing(preset)).toBe(true);
    expect(isEasing('cubic-bezier(0.6, 0, 0.5, 1)')).toBe(true);
    expect(isEasing('easeOutBack')).toBe(false);
    expect(isEasing('constructor')).toBe(false);
  });

  it('resolves presets to their exact registry function, so existing projects render identically', () => {
    for (const preset of EASING_PRESETS) expect(resolveEasing(preset)).toBe(EASINGS[preset]);
    expect(progress(5, 0, 10, 'easeOutQuint')).toBe(EASINGS.easeOutQuint(0.5));
    expect(interpolate(5, [0, 10], [100, 200], { easing: 'easeInCubic' })).toBe(100 + 100 * EASINGS.easeInCubic(0.5));
  });

  it('resolves a custom curve with the same solver as easeInOutSoft, caching one function per string', () => {
    const soft = resolveEasing('cubic-bezier(0.6, 0, 0.5, 1)');
    for (let i = 0; i <= 100; i++) expect(soft(i / 100)).toBe(EASINGS.easeInOutSoft(i / 100));
    expect(resolveEasing('cubic-bezier(0.6, 0, 0.5, 1)')).toBe(soft);
    expect(progress(5, 0, 10, 'cubic-bezier(0, 0, 1, 1)')).toBeCloseTo(0.5, 9);
    expect(() => resolveEasing('cubic-bezier(2, 0, 0, 1)' as Easing)).toThrow(/Unknown easing/);
  });

  it('gives every preset a bezier shape within 0.015 of the real curve (exact for linear and easeInOutSoft)', () => {
    for (const preset of EASING_PRESETS) {
      const [x1, y1, x2, y2] = EASING_PRESET_BEZIERS[preset];
      const f = cubicBezier(x1, y1, x2, y2);
      for (let i = 0; i <= 200; i++) expect(Math.abs(f(i / 200) - EASINGS[preset](i / 200)), preset).toBeLessThan(0.015);
    }
    expect(easingBezier('easeInOutSoft')).toEqual([0.6, 0, 0.5, 1]);
    expect(easingBezier('linear')).toEqual([0, 0, 1, 1]);
    expect(easingBezier('cubic-bezier(0.1, 0.2, 0.3, 0.4)')).toEqual([0.1, 0.2, 0.3, 0.4]);
  });
});

describe('easeInOutSoft', () => {
  const soft = EASINGS.easeInOutSoft;
  const sine = EASINGS.easeInOutSine;

  it('leaves rest well over twice as gently as easeInOutSine', () => {
    expect(soft(0.01)).toBeLessThan(0.45 * sine(0.01));
    expect(soft(0.1)).toBeLessThan(0.5 * sine(0.1));
    expect(soft(0.2)).toBeLessThan(0.6 * sine(0.2));
  });

  it('still lands smoothly: zero end speed and a softer settle than easeInOutSine', () => {
    expect(speedAt(soft, 1 - 1e-3, 1e-4)).toBeLessThan(0.01);
    expect(1 - soft(0.95)).toBeLessThan(1 - sine(0.95));
    expect(1 - soft(0.9)).toBeLessThan(1 - sine(0.9));
  });

  it('peaks a little after the middle at under 1.45x easeInOutSine, so a ~1.4x longer move is no faster', () => {
    const peak = peakSpeed(soft);
    expect(peak.at).toBeGreaterThan(0.5);
    expect(peak.at).toBeLessThan(0.6);
    expect(peak.speed).toBeLessThan(1.45 * (Math.PI / 2));
  });
});
