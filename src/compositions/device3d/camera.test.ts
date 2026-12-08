import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import { phoneRestRect } from '../../engine/geometry';
import { calibrateStudioCamera } from './camera';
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
});
