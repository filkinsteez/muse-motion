import * as THREE from 'three';
import type { FormatSpec } from '../../engine/formats';
import type { PhoneRest } from '../../engine/schema';
import { PHONE_DIMS } from './specs';

/** Telephoto studio product lens (~95mm equivalent) — zero wide-angle distortion. */
export const TELEPHOTO_FOV_DEG = 24;

export interface CalibratedCameraResult {
  camera: THREE.PerspectiveCamera;
  /** World units per CSS pixel at the phone's reference Z plane. */
  worldPerPx: number;
  /** Camera Z distance in world units. */
  cameraZ: number;
}

/**
 * Calibrates a telephoto PerspectiveCamera with tilt-shift optical offset (`setViewOffset`) so that:
 * 1. At rest (position (0, 0, 0), yaw/pitch/roll = 0), the phone's outer silhouette at `zSilhouetteRef`
 *    projects to EXACTLY `rest.height` px centered at `(rest.cx, rest.cy)` (matching `phoneRestRect`
 *    within < 0.5 px across 9x16, 16x9, and 4x5, with zero vertical keystone!).
 * 2. Translating the phone in world XY by `(motion.x * worldPerPx, -motion.y * worldPerPx)` moves
 *    it cleanly through 3D perspective space so rising from below reveals the bottom USB-C rail.
 */
export function calibrateStudioCamera(opts: {
  format: FormatSpec;
  rest: PhoneRest;
  modelHeight?: number;
  zSilhouetteRef?: number;
  fovDeg?: number;
  target?: THREE.PerspectiveCamera;
}): CalibratedCameraResult {
  const {
    format,
    rest,
    modelHeight = PHONE_DIMS.height,
    zSilhouetteRef = PHONE_DIMS.zSilhouetteRef,
    fovDeg = TELEPHOTO_FOV_DEG,
  } = opts;

  const aspect = format.width / format.height;
  const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);

  // Distance from camera to silhouette reference plane so modelHeight maps to rest.height px.
  const distToRef = (modelHeight * format.height) / (2 * rest.height * tanHalfFov);
  const cameraZ = distToRef + zSilhouetteRef;
  const worldPerPx = modelHeight / rest.height;

  const camera = opts.target ?? new THREE.PerspectiveCamera(fovDeg, aspect, 0.25, 40);
  camera.fov = fovDeg;
  camera.aspect = aspect;
  camera.near = Math.max(0.2, cameraZ * 0.1);
  camera.far = cameraZ * 6;
  camera.position.set(0, 0, cameraZ);
  camera.rotation.set(0, 0, 0);
  camera.lookAt(0, 0, 0);

  // Architectural / studio tilt-shift offset so the optical axis lands directly at (rest.cx, rest.cy).
  const offsetX = format.width / 2 - rest.cx;
  const offsetY = format.height / 2 - rest.cy;
  if (Math.abs(offsetX) > 1e-6 || Math.abs(offsetY) > 1e-6) {
    camera.setViewOffset(format.width, format.height, offsetX, offsetY, format.width, format.height);
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  return { camera, worldPerPx, cameraZ };
}
