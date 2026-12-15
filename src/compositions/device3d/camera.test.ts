import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import { phoneRestRect } from '../../engine/geometry';
import { calibrateStudioCamera, computeScaledViewportRect } from './camera';
import { PHONE_3D_ASPECT, PHONE_DIMS } from './specs';

describe('calibrateStudioCamera', () => {
  const cases = [
    { format: FORMATS['9x16'], rest: { cx: 540, cy: 960, height: 1360 } },
    { format: FORMATS['16x9'], rest: { cx: 960, cy: 540, height: 940 } },
    { format: FORMATS['4x5'], rest: { cx: 540, cy: 675, height: 1200 } },
    { format: FORMATS['16x9'], rest: { cx: 610, cy: 580, height: 820 } },
    // Close-up framing where phone height exceeds viewport height
    { format: FORMATS['9x16'], rest: { cx: 540, cy: 1005, height: 1960 } },
    { format: FORMATS['16x9'], rest: { cx: 960, cy: 520, height: 1260 } },
    { format: FORMATS['4x5'], rest: { cx: 540, cy: 650, height: 1580 } },
  ];

  for (const c of cases) {
    it(`projects resting silhouette within 0.5 px of phoneRestRect (${c.format.id}, cx=${c.rest.cx}, cy=${c.rest.cy}, h=${c.rest.height})`, () => {
      const { camera, cameraZ } = calibrateStudioCamera({ format: c.format, rest: c.rest });
      const expected = phoneRestRect(c.rest, PHONE_3D_ASPECT);

      // Front glass sits well beyond the camera near plane even in tight close-ups
      expect(cameraZ - PHONE_DIMS.halfDepth).toBeGreaterThan(camera.near * 2);

      const proj = (x: number, y: number, z: number) => {
        const v = new THREE.Vector3(x, y, z).project(camera);
        return {
          x: (v.x * 0.5 + 0.5) * c.format.width,
          y: (-v.y * 0.5 + 0.5) * c.format.height,
        };
      };

      const tl = proj(-PHONE_DIMS.width / 2, PHONE_DIMS.height / 2, PHONE_DIMS.zSilhouetteRef);
      const br = proj(PHONE_DIMS.width / 2, -PHONE_DIMS.height / 2, PHONE_DIMS.zSilhouetteRef);

      expect(Math.abs(tl.x - expected.x)).toBeLessThan(0.5);
      expect(Math.abs(tl.y - expected.y)).toBeLessThan(0.5);
      expect(Math.abs((br.x - tl.x) - expected.width)).toBeLessThan(0.5);
      expect(Math.abs((br.y - tl.y) - expected.height)).toBeLessThan(0.5);
    });
  }

  it('overscans the WebGL frustum when TransitionWrap scales < 1 while preserving sub-pixel 1:1 local projection', () => {
    // Reproduces payoff-phone in 16x9 (cy=-10, height=2060) during a pull-out lens-warp where the
    // upper titanium bezel extends far above y=0 in unscaled coordinates and enters the viewport.
    const format = FORMATS['16x9'];
    const rest = { cx: 960, cy: -10, height: 2060 };

    // Settled / zoom-in transitions need zero overscan.
    expect(computeScaledViewportRect({ width: format.width, height: format.height, scale: 1, focusX: 0.5, focusY: 0.5 })).toBeNull();
    expect(computeScaledViewportRect({ width: format.width, height: format.height, scale: 1.65, focusX: 0.5, focusY: 0.5 })).toBeNull();

    for (const cfg of [
      { format: FORMATS['16x9'], scale: 0.56, focusX: 0.5, focusY: 0.5 },
      { format: FORMATS['9x16'], scale: 0.62, focusX: 0.25, focusY: 0.8 },
      { format: FORMATS['4x5'], scale: 0.5, focusX: 0.8, focusY: 0.2 },
    ]) {
      const rect = computeScaledViewportRect({
        width: cfg.format.width,
        height: cfg.format.height,
        scale: cfg.scale,
        focusX: cfg.focusX,
        focusY: cfg.focusY,
      });
      expect(rect).not.toBeNull();
      // Exact aspect ratio match so WebGL backing buffer maps 1:1 without non-uniform stretch.
      expect(rect!.width / rect!.height).toBeCloseTo(cfg.format.width / cfg.format.height, 6);

      // Under CSS scale(s) about (focusX * W, focusY * H), the overscanned rect covers all 4 edges with bleed.
      const fx = cfg.focusX * cfg.format.width;
      const fy = cfg.focusY * cfg.format.height;
      const vpLeft = fx + (rect!.x - fx) * cfg.scale;
      const vpTop = fy + (rect!.y - fy) * cfg.scale;
      const vpRight = fx + (rect!.x + rect!.width - fx) * cfg.scale;
      const vpBottom = fy + (rect!.y + rect!.height - fy) * cfg.scale;
      expect(vpLeft).toBeLessThan(0);
      expect(vpTop).toBeLessThan(0);
      expect(vpRight).toBeGreaterThan(cfg.format.width);
      expect(vpBottom).toBeGreaterThan(cfg.format.height);
    }

    const overscan = computeScaledViewportRect({
      width: format.width,
      height: format.height,
      scale: 0.56,
      focusX: 0.5,
      focusY: 0.5,
    })!;
    const base = calibrateStudioCamera({ format, rest });
    const wide = calibrateStudioCamera({ format, rest, viewportRect: overscan });

    // Check rotated 3D points — including upper bezel vertices that sit at y < 0 in unscaled space
    // (clipped in the base camera's NDC, yet visible once scaled down to 0.56x inside the viewport).
    const model = new THREE.Object3D();
    model.rotation.order = 'YXZ';
    model.rotation.set(-0.18, -0.35, -0.05);
    model.updateMatrixWorld(true);

    const samplePoints = [
      new THREE.Vector3(-PHONE_DIMS.width / 2, PHONE_DIMS.height * 0.12, PHONE_DIMS.zFrontGlass),
      new THREE.Vector3(PHONE_DIMS.width / 2, PHONE_DIMS.height * 0.12, PHONE_DIMS.zFrontGlass),
      new THREE.Vector3(-PHONE_DIMS.screenWidth / 2, 0, PHONE_DIMS.zOled),
      new THREE.Vector3(PHONE_DIMS.screenWidth / 2, -PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
    ];

    for (const pt of samplePoints) {
      const worldPt = pt.clone().applyMatrix4(model.matrixWorld);
      const ndcBase = worldPt.clone().project(base.camera);
      const baseCss = {
        x: (ndcBase.x * 0.5 + 0.5) * format.width,
        y: (-ndcBase.y * 0.5 + 0.5) * format.height,
      };

      const ndcWide = worldPt.clone().project(wide.camera);
      const wideCss = {
        x: overscan.x + (ndcWide.x * 0.5 + 0.5) * overscan.width,
        y: overscan.y + (-ndcWide.y * 0.5 + 0.5) * overscan.height,
      };

      // Sub-micropixel exact agreement with DOM homography (which projects through `base.camera`).
      expect(wideCss.x).toBeCloseTo(baseCss.x, 4);
      expect(wideCss.y).toBeCloseTo(baseCss.y, 4);

      // The upper-bezel point (y < 0 in unscaled space, previously clipped above ndcBase.y > 1)
      // now lands strictly inside the overscanned WebGL NDC frustum [-1, 1]!
      if (baseCss.y < 0) {
        expect(ndcBase.y).toBeGreaterThan(1);
        expect(ndcWide.y).toBeLessThan(1);
        expect(ndcWide.y).toBeGreaterThan(-1);
      }
    }
  });
});
