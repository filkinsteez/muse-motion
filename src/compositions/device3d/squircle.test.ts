import { describe, expect, it } from 'vitest';
import { THREAD_SCREEN } from '../../engine/defaults';
import { PHONE_3D_ASPECT, PHONE_DIMS } from './specs';
import { contourPerimeter, offsetContour, squircleContour } from './squircle';

describe('squircle & CAD phone dimensions', () => {
  it('keeps the display aperture at exact 393:852 with uniform borders', () => {
    expect(PHONE_DIMS.screenWidth / PHONE_DIMS.screenHeight).toBeCloseTo(
      THREAD_SCREEN.width / THREAD_SCREEN.height,
      12,
    );
    const borderX = (PHONE_DIMS.width - PHONE_DIMS.screenWidth) / 2;
    const borderY = (PHONE_DIMS.height - PHONE_DIMS.screenHeight) / 2;
    expect(borderX).toBeCloseTo(borderY, 12);
    expect(PHONE_3D_ASPECT).toBeCloseTo(71.5 / 149.6, 10);
  });

  it('produces a smooth closed G2 contour with unit outward normals', () => {
    const screen = squircleContour({
      width: PHONE_DIMS.screenWidth,
      height: PHONE_DIMS.screenHeight,
      cornerRadius: PHONE_DIMS.screenCornerRadius,
      exponent: PHONE_DIMS.squircleExponent,
      pullbackRatio: PHONE_DIMS.squirclePullbackRatio,
      segmentsPerCorner: 36,
    });

    expect(screen.length).toBeGreaterThan(150);
    for (const p of screen) {
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1, 10);
    }

    // Bounding box matches screen dimensions
    const xs = screen.map((p) => p.x);
    const ys = screen.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(PHONE_DIMS.screenWidth, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(PHONE_DIMS.screenHeight, 6);
    expect(contourPerimeter(screen)).toBeGreaterThan(2 * (PHONE_DIMS.screenWidth + PHONE_DIMS.screenHeight) * 0.9);
  });

  it('parallel offset preserves uniform border thickness around every corner', () => {
    const screen = squircleContour({
      width: PHONE_DIMS.screenWidth,
      height: PHONE_DIMS.screenHeight,
      cornerRadius: PHONE_DIMS.screenCornerRadius,
      segmentsPerCorner: 24,
    });
    const outer = offsetContour(screen, PHONE_DIMS.totalBorder);
    expect(outer.length).toBe(screen.length);

    for (let i = 0; i < screen.length; i++) {
      const dist = Math.hypot(outer[i]!.x - screen[i]!.x, outer[i]!.y - screen[i]!.y);
      expect(dist).toBeCloseTo(PHONE_DIMS.totalBorder, 10);
    }
  });
});
