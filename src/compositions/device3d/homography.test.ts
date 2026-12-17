import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { THREAD_SCREEN } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { calibrateStudioCamera } from './camera';
import { MOVING_FRONT_ON_TURN_DEG, applyHomography, projectScreenHomography } from './homography';
import { PHONE_DIMS } from './specs';

const SCREEN_CORNERS: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
  new THREE.Vector3(-PHONE_DIMS.screenWidth / 2, PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(PHONE_DIMS.screenWidth / 2, PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(PHONE_DIMS.screenWidth / 2, -PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
  new THREE.Vector3(-PHONE_DIMS.screenWidth / 2, -PHONE_DIMS.screenHeight / 2, PHONE_DIMS.zOled),
];

function projectPoint(pt: THREE.Vector3, matrixWorld: THREE.Matrix4, camera: THREE.Camera, w: number, h: number) {
  const v = pt.clone().applyMatrix4(matrixWorld).project(camera);
  return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
}

describe('projectScreenHomography', () => {
  it('matches Three.js camera projection to sub-micropixel precision across arbitrary 3/4 poses', () => {
    const format = FORMATS['9x16'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 540, cy: 910, height: 1520 } });

    const poses = [
      { pos: [0, 0, 0], rot: [0, 0, 0] },
      { pos: [0, -0.35, -0.1], rot: [-0.18, -0.45, -0.04] },
      { pos: [0.22, 0.14, -0.08], rot: [0.12, 0.52, 0.08] },
    ] as const;

    for (const p of poses) {
      const obj = new THREE.Object3D();
      obj.rotation.order = 'YXZ';
      obj.position.set(p.pos[0], p.pos[1], p.pos[2]);
      obj.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
      obj.updateMatrixWorld(true);

      const proj = projectScreenHomography({
        cornersLocal: SCREEN_CORNERS,
        modelMatrixWorld: obj.matrixWorld,
        camera,
        viewportWidth: format.width,
        viewportHeight: format.height,
        domWidth: THREAD_SCREEN.width,
        domHeight: THREAD_SCREEN.height,
      });

      expect(proj.frontFacing).toBe(true);

      // Verify 4 corners + center + off-center interior samples match Three.js projection identically!
      const testSamples = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0.5, 0.5],
        [0.23, 0.71],
        [0.84, 0.19],
      ] as const;

      for (const [uNorm, vNorm] of testSamples) {
        const localPt = new THREE.Vector3(
          (uNorm - 0.5) * PHONE_DIMS.screenWidth,
          (0.5 - vNorm) * PHONE_DIMS.screenHeight,
          PHONE_DIMS.zOled,
        );
        const expected = projectPoint(localPt, obj.matrixWorld, camera, format.width, format.height);
        const mapped = applyHomography(proj.matrix3x3, uNorm * THREAD_SCREEN.width, vNorm * THREAD_SCREEN.height);
        expect(mapped.x).toBeCloseTo(expected.x, 5);
        expect(mapped.y).toBeCloseTo(expected.y, 5);
      }
    }
  });

  it('uses clean 2D translate+scale at settled front-on rest and matrix3d during 3/4 turns', () => {
    const format = FORMATS['16x9'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 960, cy: 530, height: 940 } });

    const restObj = new THREE.Object3D();
    restObj.updateMatrixWorld(true);
    const restProj = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: restObj.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    });
    expect(restProj.isAxisAlignedRest).toBe(true);
    expect(restProj.cssTransform).toMatch(/^translate\(/);
    expect(restProj.cssTransform).toContain('scale(');

    const turnObj = new THREE.Object3D();
    turnObj.rotation.set(-0.15, -0.45, -0.03);
    turnObj.updateMatrixWorld(true);
    const turnProj = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: turnObj.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    });
    expect(turnProj.isAxisAlignedRest).toBe(false);
    expect(turnProj.cssTransform).toMatch(/^matrix3d\(/);
  });

  it('turns a moving front-on screen by a hair about its centre so glyphs glide instead of snapping to whole pixels', () => {
    const format = FORMATS['9x16'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 540, cy: 960, height: 1820 } });
    const obj = new THREE.Object3D();
    obj.updateMatrixWorld(true);
    const input = {
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: obj.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    };
    const still = projectScreenHomography(input);
    const moving = projectScreenHomography({ ...input, moving: true });
    expect(still.cssTransform).toMatch(/^translate\(/);
    expect(moving.isAxisAlignedRest).toBe(true);
    expect(moving.cssTransform).toMatch(/^matrix\(/);

    // Same placement as the still frame to within a pixel at every corner, and exact at the centre.
    const [a, b, c, d, e, f] = moving.cssTransform.slice(7, -1).split(',').map(Number);
    const map = (u: number, v: number) => ({ x: a * u + c * v + e, y: b * u + d * v + f });
    const { width: w, height: h } = THREAD_SCREEN;
    for (const [u, v] of [[0, 0], [w, 0], [w, h], [0, h]] as const) {
      const exact = applyHomography(still.matrix3x3, u, v);
      expect(Math.hypot(map(u, v).x - exact.x, map(u, v).y - exact.y)).toBeLessThan(1);
    }
    const centre = applyHomography(still.matrix3x3, w / 2, h / 2);
    expect(map(w / 2, h / 2).x).toBeCloseTo(centre.x, 4);
    expect(map(w / 2, h / 2).y).toBeCloseTo(centre.y, 4);
    expect(Math.abs(b / a)).toBeCloseTo(Math.tan((MOVING_FRONT_ON_TURN_DEG * Math.PI) / 180), 6);
  });

  it('marks screen back-facing when rotated past 90 degrees', () => {
    const format = FORMATS['9x16'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 540, cy: 960, height: 1400 } });
    const backObj = new THREE.Object3D();
    backObj.rotation.y = Math.PI;
    backObj.updateMatrixWorld(true);

    const proj = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: backObj.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    });
    expect(proj.frontFacing).toBe(false);
  });

  it('handles steep pitch angles cleanly (85° stays finite and front-facing; 90° hides edge-on cleanly without NaN)', () => {
    const format = FORMATS['9x16'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 540, cy: 960, height: 1400 } });

    const pitch85 = new THREE.Object3D();
    pitch85.rotation.order = 'YXZ';
    pitch85.rotation.x = (-85 * Math.PI) / 180;
    pitch85.updateMatrixWorld(true);
    const p85 = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: pitch85.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    });
    expect(p85.frontFacing).toBe(true);
    expect(p85.matrix3x3.every((v) => Number.isFinite(v))).toBe(true);
    expect(p85.cssTransform).not.toContain('NaN');

    const pitch90 = new THREE.Object3D();
    pitch90.rotation.order = 'YXZ';
    pitch90.rotation.x = (-90 * Math.PI) / 180;
    pitch90.updateMatrixWorld(true);
    const p90 = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: pitch90.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width,
      domHeight: THREAD_SCREEN.height,
    });
    expect(p90.frontFacing).toBe(false);
    expect(p90.matrix3x3.every((v) => Number.isFinite(v))).toBe(true);
    expect(p90.cssTransform).not.toContain('NaN');
  });

  it('foreshortens projected screen width accurately by ~cos(45°) at yaw = ±45°', () => {
    const format = FORMATS['9x16'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 540, cy: 960, height: 1400 } });
    const widthAtYaw = (deg: number) => {
      const obj = new THREE.Object3D();
      obj.rotation.order = 'YXZ';
      obj.rotation.y = (deg * Math.PI) / 180;
      obj.updateMatrixWorld(true);
      const p = projectScreenHomography({
        cornersLocal: SCREEN_CORNERS,
        modelMatrixWorld: obj.matrixWorld,
        camera,
        viewportWidth: format.width,
        viewportHeight: format.height,
        domWidth: THREAD_SCREEN.width,
        domHeight: THREAD_SCREEN.height,
      });
      const [tl, tr, br, bl] = p.corners;
      return ((tr.x - tl.x) + (br.x - bl.x)) / 2;
    };
    const w0 = widthAtYaw(0);
    const wPos45 = widthAtYaw(45);
    const wNeg45 = widthAtYaw(-45);
    expect(wPos45 / w0).toBeGreaterThan(0.69);
    expect(wPos45 / w0).toBeLessThan(0.74);
    expect(wNeg45 / w0).toBeCloseTo(wPos45 / w0, 4);
  });

  it('emits scientific notation for matrix3d entries so Blink never truncates projective H[6]/H[7] past 1e-7', () => {
    const format = FORMATS['16x9'];
    const { camera } = calibrateStudioCamera({ format, rest: { cx: 960, cy: 638, height: 816 } });
    const obj = new THREE.Object3D();
    obj.rotation.order = 'YXZ';
    obj.rotation.set((-5 * Math.PI) / 180, (-8 * Math.PI) / 180, (-1.5 * Math.PI) / 180);
    obj.updateMatrixWorld(true);

    const proj = projectScreenHomography({
      cornersLocal: SCREEN_CORNERS,
      modelMatrixWorld: obj.matrixWorld,
      camera,
      viewportWidth: format.width,
      viewportHeight: format.height,
      domWidth: THREAD_SCREEN.width * 2,
      domHeight: THREAD_SCREEN.height * 2,
      moving: true,
    });

    expect(proj.isAxisAlignedRest).toBe(false);
    expect(proj.cssTransform).toMatch(/^matrix3d\(/);
    const tokens = proj.cssTransform.slice(9, -1).split(',').map((s) => s.trim());
    expect(tokens).toHaveLength(16);
    // Projective terms H[6] (index 3) and H[7] (index 7) lie in ~1e-5; scientific notation prevents Blink's 1e-7 fixed-decimal truncation.
    expect(tokens[3]).toMatch(/^-?\d\.\d{9}e-\d+$/);
    expect(tokens[7]).toMatch(/^-?\d\.\d{9}e-\d+$/);
    expect(Number(tokens[3])).toBeCloseTo(proj.matrix3x3[6], 12);
    expect(Number(tokens[7])).toBeCloseTo(proj.matrix3x3[7], 12);
  });
});
