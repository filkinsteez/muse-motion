import * as THREE from 'three';
import type { FormatSpec } from '../../engine/formats';
import type { PhoneRest } from '../../engine/schema';
import { PHONE_DIMS } from './specs';

/** Telephoto studio product lens (~95mm equivalent) — zero wide-angle distortion. */
export const TELEPHOTO_FOV_DEG = 24;

export interface CameraViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CalibratedCameraResult {
  camera: THREE.PerspectiveCamera;
  /** World units per CSS pixel at the phone's reference Z plane. */
  worldPerPx: number;
  /** Camera Z distance in world units. */
  cameraZ: number;
}

/**
 * Computes the child-space pixel rectangle mapped onto the full `[0..width, 0..height]` viewport
 * (plus a tiny aspect-preserving bleed margin `padPx`) when an ancestor applies CSS
 * `transform: scale(scale)` around `(focusX * width, focusY * height)`.
 *
 * Returns `null` when `scale >= 1` (settled or zooming in), since `[0..width, 0..height]` already
 * covers 100% of the final viewport.
 */
export function computeScaledViewportRect(opts: {
  width: number;
  height: number;
  scale: number;
  focusX: number;
  focusY: number;
  padPx?: number;
}): CameraViewportRect | null {
  const { width, height, scale, focusX, focusY, padPx = 4 } = opts;
  if (!Number.isFinite(scale) || scale <= 0 || scale >= 1 - 1e-6 || width <= 0 || height <= 0) {
    return null;
  }
  const safeScale = Math.max(scale, 0.05);
  const pad = Math.max(0, padPx);
  const aspect = width / height;
  // Preserve exact viewport aspect ratio so the WebGL backing buffer maps 1:1 with zero stretch.
  const padX = aspect >= 1 ? pad : pad * aspect;
  const padY = aspect >= 1 ? pad / aspect : pad;
  const fxPx = focusX * width;
  const fyPx = focusY * height;
  return {
    x: fxPx + (-padX - fxPx) / safeScale,
    y: fyPx + (-padY - fyPx) / safeScale,
    width: (width + 2 * padX) / safeScale,
    height: (height + 2 * padY) / safeScale,
  };
}

/**
 * Calibrates a telephoto PerspectiveCamera with tilt-shift optical offset (`setViewOffset`) so that:
 * 1. At rest (position (0, 0, 0), yaw/pitch/roll = 0), the phone's outer silhouette at `zSilhouetteRef`
 *    projects to EXACTLY `rest.height` px centered at `(rest.cx, rest.cy)` (matching `phoneRestRect`
 *    within < 0.5 px across 9x16, 16x9, and 4x5, with zero vertical keystone!).
 * 2. Translating the phone in world XY by `(motion.x * worldPerPx, -motion.y * worldPerPx)` moves
 *    it cleanly through 3D perspective space so rising from below reveals the bottom USB-C rail.
 * 3. When an optional `viewportRect` expands beyond `[0..format.width, 0..format.height]` (e.g.
 *    during a pull-out transition where CSS `scale < 1` reveals off-screen phone edges), the
 *    frustum window widens around the exact same optical axis so every 3D vertex projects to the
 *    exact same local CSS coordinate as the un-overscanned camera.
 */
export function calibrateStudioCamera(opts: {
  format: FormatSpec;
  rest: PhoneRest;
  modelHeight?: number;
  zSilhouetteRef?: number;
  fovDeg?: number;
  viewportRect?: CameraViewportRect;
  target?: THREE.PerspectiveCamera;
}): CalibratedCameraResult {
  const {
    format,
    rest,
    modelHeight = PHONE_DIMS.height,
    zSilhouetteRef = PHONE_DIMS.zSilhouetteRef,
    fovDeg = TELEPHOTO_FOV_DEG,
    viewportRect,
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
  const baseOffsetX = format.width / 2 - rest.cx;
  const baseOffsetY = format.height / 2 - rest.cy;
  const viewX = viewportRect?.x ?? 0;
  const viewY = viewportRect?.y ?? 0;
  const viewW = viewportRect?.width ?? format.width;
  const viewH = viewportRect?.height ?? format.height;
  const offsetX = baseOffsetX + viewX;
  const offsetY = baseOffsetY + viewY;

  const needsViewOffset =
    Math.abs(offsetX) > 1e-6 ||
    Math.abs(offsetY) > 1e-6 ||
    Math.abs(viewW - format.width) > 1e-6 ||
    Math.abs(viewH - format.height) > 1e-6;

  if (needsViewOffset) {
    camera.setViewOffset(format.width, format.height, offsetX, offsetY, viewW, viewH);
  } else {
    camera.clearViewOffset();
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  return { camera, worldPerPx, cameraZ };
}
