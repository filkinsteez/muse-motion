import * as THREE from 'three';

export interface Vec2 {
  x: number;
  y: number;
}

export interface ScreenProjection {
  /** Top-Left, Top-Right, Bottom-Right, Bottom-Left corners in viewport CSS pixels. */
  corners: [Vec2, Vec2, Vec2, Vec2];
  /** True when the front face of the screen faces toward the camera. */
  frontFacing: boolean;
  /** True when the projected quad is axis-aligned with zero perspective warp (settled front-on). */
  isAxisAlignedRest: boolean;
  /** Exact CSS transform string (`translate(...) scale(...)` at rest, `matrix(...)` for a moving front-on screen, `matrix3d(...)` during 3D turns). */
  cssTransform: string;
  /** 3x3 row-major projective homography H mapping (u, v, 1) -> (w*x, w*y, w). */
  matrix3x3: [number, number, number, number, number, number, number, number, number];
}

/**
 * Solves an 8x8 linear system A * x = b via Gaussian elimination with partial pivoting.
 */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]!]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    let best = Math.abs(M[col]![col]!);
    for (let row = col + 1; row < n; row++) {
      const v = Math.abs(M[row]![col]!);
      if (v > best) {
        best = v;
        pivot = row;
      }
    }
    if (best < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col]!;
      M[col] = M[pivot]!;
      M[pivot] = tmp;
    }

    const diag = M[col]![col]!;
    for (let k = col; k <= n; k++) M[col]![k]! /= diag;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row]![col]!;
      if (factor === 0) continue;
      for (let k = col; k <= n; k++) {
        M[row]![k]! -= factor * M[col]![k]!;
      }
    }
  }

  return M.map((row) => row[n]!);
}

/**
 * Computes the exact 2D planar projective homography mapping source rectangle
 * (0,0), (srcW,0), (srcW,srcH), (0,srcH) to the 4 destination viewport corners
 * [TL, TR, BR, BL].
 */
export function computeHomography(
  srcW: number,
  srcH: number,
  dst: readonly [Vec2, Vec2, Vec2, Vec2],
): [number, number, number, number, number, number, number, number, number] | null {
  const src: [Vec2, Vec2, Vec2, Vec2] = [
    { x: 0, y: 0 },
    { x: srcW, y: 0 },
    { x: srcW, y: srcH },
    { x: 0, y: srcH },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = src[i]!.x;
    const v = src[i]!.y;
    const x = dst[i]!.x;
    const y = dst[i]!.y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const h = solve8x8(A, b);
  if (!h) return null;
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

// Blink's fast fixed-decimal CSS number tokenizer truncates digits past the 7th decimal place (1e-7)
// when no exponent is present (e.g., `-0.00002325123456` silently parses as `-0.0000232`). Because
// projective homography entries H[6] and H[7] lie in [1e-6, 1e-4] for 1°-45° 3D phone tilts, fixed
// decimal formatting drops 3+ significant digits and makes H[6]/H[7] freeze for 2-6 frames then snap
// by 1e-7 (a 0.17-0.26 px backwards sawtooth wiggle across the entire phone UI). Formatting non-zero
// matrix entries in scientific notation (`toExponential(9)`) bypasses Blink's fixed-decimal path and
// preserves full precision across every 3D pose.
function formatMatrixNumber(n: number): string {
  if (Math.abs(n) < 1e-12) return '0';
  return n.toExponential(9);
}

// A front-on screen that moves (the payoff push-in) is drawn with this tiny turn about its centre (< 1px at the
// corners, inside the bezel bleed). With a pure scale + translate matrix Skia snaps every glyph baseline to whole
// device pixels, so a slow zoom stepped 1px every other frame; Skia treats turns under ~0.015° as axis-aligned.
// The 3D path is no answer: during a zoom the compositor re-rasters the layer at changing scales and text weight
// flickers.
export const MOVING_FRONT_ON_TURN_DEG = 0.05;

function movingFrontOnTransform(tl: Vec2, sx: number, sy: number, domWidth: number, domHeight: number): string {
  const a = (MOVING_FRONT_ON_TURN_DEG * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const cx = domWidth / 2;
  const cy = domHeight / 2;
  const e = tl.x + sx * (cx - cos * cx + sin * cy);
  const f = tl.y + sy * (cy - sin * cx - cos * cy);
  return `matrix(${formatMatrixNumber(sx * cos)}, ${formatMatrixNumber(sy * sin)}, ${formatMatrixNumber(-sx * sin)}, ${formatMatrixNumber(sy * cos)}, ${formatMatrixNumber(e)}, ${formatMatrixNumber(f)})`;
}

/** Applies a 3x3 row-major homography to a source point (u, v). */
export function applyHomography(
  H: readonly [number, number, number, number, number, number, number, number, number],
  u: number,
  v: number,
): Vec2 {
  const w = H[6] * u + H[7] * v + H[8];
  return {
    x: (H[0] * u + H[1] * v + H[2]) / w,
    y: (H[3] * u + H[4] * v + H[5]) / w,
  };
}

/**
 * Projects 4 local-space OLED display corners [TL, TR, BR, BL] through the phone's world matrix
 * and Three.js camera into viewport CSS pixels, and returns the exact CSS transform locking
 * a (srcW × srcH) DOM element sub-pixel-tight to the 3D display mesh.
 */
export function projectScreenHomography(opts: {
  cornersLocal: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  modelMatrixWorld: THREE.Matrix4;
  camera: THREE.Camera;
  viewportWidth: number;
  viewportHeight: number;
  domWidth: number;
  domHeight: number;
  /** The phone moves at this frame (e.g. a front-on push-in); see MOVING_FRONT_ON_TURN_DEG. */
  moving?: boolean;
}): ScreenProjection {
  const { cornersLocal, modelMatrixWorld, camera, viewportWidth, viewportHeight, domWidth, domHeight } = opts;

  const tmp = new THREE.Vector3();
  let behindCamera = false;
  const projected = cornersLocal.map((c) => {
    tmp.copy(c).applyMatrix4(modelMatrixWorld).project(camera);
    if (!Number.isFinite(tmp.x) || !Number.isFinite(tmp.y) || !Number.isFinite(tmp.z) || tmp.z >= 1) {
      behindCamera = true;
    }
    return {
      x: (tmp.x * 0.5 + 0.5) * viewportWidth,
      y: (-tmp.y * 0.5 + 0.5) * viewportHeight,
    };
  }) as [Vec2, Vec2, Vec2, Vec2];

  // Check world-space display normal against camera view vector so near-90° edge-on angles hide cleanly.
  const nLocal = new THREE.Vector3(0, 0, 1);
  const nWorld = nLocal.transformDirection(modelMatrixWorld);
  const centerWorld = new THREE.Vector3(0, 0, 0).applyMatrix4(modelMatrixWorld);
  const camWorld = new THREE.Vector3();
  camera.getWorldPosition(camWorld);
  const toCam = camWorld.sub(centerWorld).normalize();
  const facingCos = nWorld.dot(toCam);

  const [tl, tr, br, bl] = projected;
  // Signed area in screen space (+Y down): CW ordering TL->TR->BR->BL yields positive cross product.
  const cross = (tr.x - tl.x) * (bl.y - tl.y) - (tr.y - tl.y) * (bl.x - tl.x);
  const solvedH = !behindCamera && facingCos > 0.03 && cross > 4 ? computeHomography(domWidth, domHeight, projected) : null;
  const validH = solvedH !== null && solvedH.every((v) => Number.isFinite(v) && Math.abs(v) < 1e7);
  const frontFacing = validH;
  const H: [number, number, number, number, number, number, number, number, number] = validH
    ? solvedH
    : [1, 0, 0, 0, 1, 0, 0, 0, 1];

  // Detect pure axis-aligned translation + uniform scale (settled front-on frame).
  // Using 2D translate+scale at rest guarantees native browser vector font rasterization
  // at full destination pixel density (zero compositor 1x bitmap upscaling).
  const isAxisAlignedRest =
    frontFacing &&
    Math.abs(H[6]) * domWidth < 1e-4 &&
    Math.abs(H[7]) * domHeight < 1e-4 &&
    Math.abs(H[1]) * domHeight < 0.05 &&
    Math.abs(H[3]) * domWidth < 0.05;

  let cssTransform: string;
  if (isAxisAlignedRest) {
    const sx = (tr.x - tl.x) / domWidth;
    const sy = (bl.y - tl.y) / domHeight;
    cssTransform = opts.moving
      ? movingFrontOnTransform(tl, sx, sy, domWidth, domHeight)
      : `translate(${tl.x.toFixed(4)}px, ${tl.y.toFixed(4)}px) scale(${sx.toFixed(6)}, ${sy.toFixed(6)})`;
  } else {
    // Column-major 4x4 embedding of 3x3 homography H:
    //   [ h00  h01  0  h02 ]
    //   [ h10  h11  0  h12 ]
    //   [  0    0   1   0  ]
    //   [ h20  h21  0   1  ]
    const fmt = formatMatrixNumber;
    cssTransform = `matrix3d(${fmt(H[0])}, ${fmt(H[3])}, 0, ${fmt(H[6])}, ${fmt(H[1])}, ${fmt(H[4])}, 0, ${fmt(H[7])}, 0, 0, 1, 0, ${fmt(H[2])}, ${fmt(H[5])}, 0, 1)`;
  }

  return {
    corners: projected,
    frontFacing,
    isAxisAlignedRest,
    cssTransform,
    matrix3x3: H,
  };
}
