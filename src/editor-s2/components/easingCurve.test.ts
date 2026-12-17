import { describe, expect, it } from 'vitest';
import { constrainToLine, type CurveBounds, type CurvePoint } from './easingCurve';

const BOUNDS: CurveBounds = { t: { min: 0, max: 1 }, p: { min: -0.5, max: 1.5 } };
const P0: CurvePoint = { t: 0, p: 0 };
const P3: CurvePoint = { t: 1, p: 1 };

/** Cross product of (point - anchor) with direction: 0 when the point is on the line. */
const offLine = (anchor: CurvePoint, direction: CurvePoint, point: CurvePoint) =>
  (point.t - anchor.t) * direction.p - (point.p - anchor.p) * direction.t;

describe('constrainToLine (Shift-drag of a bezier handle)', () => {
  it('only lengthens or shortens the handle: movement across the line is ignored', () => {
    const direction = { t: 0.2, p: 0.4 };
    // twice along the handle, plus a sideways component perpendicular to it
    const target = { t: 0.4 - 0.4 * 0.3, p: 0.8 + 0.2 * 0.3 };
    const out = constrainToLine(P0, direction, target, BOUNDS);
    expect(out.t).toBeCloseTo(0.4, 12);
    expect(out.p).toBeCloseTo(0.8, 12);
  });

  it('measures nearness in plot pixels, so the handle tracks the pointer as drawn on the non-square graph', () => {
    const direction = { t: 0.2, p: 0.4 };
    const scale = { t: 150, p: 56 };
    const target = { t: 0.5, p: 0.3 };
    const out = constrainToLine(P0, direction, target, BOUNDS, scale);
    expect(offLine(P0, direction, out)).toBeCloseTo(0, 12);
    // the pixel-space foot of the perpendicular: (target - out) is perpendicular to the direction in pixels
    const residual = { t: (target.t - out.t) * scale.t, p: (target.p - out.p) * scale.p };
    expect(residual.t * direction.t * scale.t + residual.p * direction.p * scale.p).toBeCloseTo(0, 9);
    expect(out).not.toEqual(constrainToLine(P0, direction, target, BOUNDS));
  });

  it('works the same from P3 = (1, 1) for the second handle', () => {
    const direction = { t: -0.3, p: 0 };
    const out = constrainToLine(P3, direction, { t: 0.4, p: 0.7 }, BOUNDS);
    expect(out.t).toBeCloseTo(0.4, 12);
    expect(out.p).toBe(1);
  });

  it('stops where the line leaves 0..1 in time instead of bending along the edge', () => {
    const out = constrainToLine(P0, { t: 1, p: 1 }, { t: 2, p: 0.5 }, BOUNDS);
    expect(out).toEqual({ t: 1, p: 1 });
    const longer = constrainToLine(P3, { t: -0.4, p: -0.4 }, { t: -3, p: -3 }, BOUNDS);
    expect(longer.t).toBeCloseTo(0, 12);
    expect(longer.p).toBeCloseTo(0, 12);
  });

  it('stops at the anchor when pushed back through it, since the far side leaves 0..1', () => {
    const out = constrainToLine(P0, { t: 0.5, p: 0.5 }, { t: -0.3, p: -0.3 }, BOUNDS);
    expect(out.t + 0).toBe(0);
    expect(out.p + 0).toBe(0);
  });

  it('stops at the progress band too, along a vertical handle', () => {
    expect(constrainToLine(P0, { t: 0, p: 1 }, { t: 0.4, p: 2 }, BOUNDS)).toEqual({ t: 0, p: 1.5 });
    expect(constrainToLine(P0, { t: 0, p: 1 }, { t: 0.4, p: -2 }, BOUNDS)).toEqual({ t: 0, p: -0.5 });
  });

  it('locks a handle sitting on its anchor to the horizontal', () => {
    expect(constrainToLine(P0, { t: 0, p: 0 }, { t: 0.3, p: 0.9 }, BOUNDS)).toEqual({ t: 0.3, p: 0 });
    expect(constrainToLine(P3, { t: -0.001, p: 0.002 }, { t: 0.6, p: 0.2 }, BOUNDS)).toEqual({ t: 0.6, p: 1 });
    expect(constrainToLine(P3, { t: 0, p: 0 }, { t: 1.4, p: 0.2 }, BOUNDS)).toEqual({ t: 1, p: 1 });
  });
});
