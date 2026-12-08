import * as THREE from 'three';

export interface ContourPoint {
  x: number;
  y: number;
  /** Exact unit outward normal in XY plane. */
  nx: number;
  ny: number;
  /** Cumulative arc length from start of loop. */
  s: number;
}

interface CornerSample {
  u: number;
  v: number;
  nu: number;
  nv: number;
}

/**
 * Generates uniform-arc-length samples along a single first-quadrant superellipse corner:
 *   |u|^p + |v|^p = 1,  u,v in [0, 1]
 * starting at (1, 0) with outward normal (1, 0) and ending at (0, 1) with outward normal (0, 1).
 * For p > 2, curvature kappa = 0 at both endpoints (true G2 continuous corner join!).
 */
function sampleQuarterSuperellipse(exponent: number, segments: number): CornerSample[] {
  const dense = Math.max(256, segments * 16);
  const invP = 2 / exponent;
  const rawU = new Float64Array(dense + 1);
  const rawV = new Float64Array(dense + 1);
  const rawT = new Float64Array(dense + 1);
  const arc = new Float64Array(dense + 1);

  for (let i = 0; i <= dense; i++) {
    const t = (i / dense) * (Math.PI / 2);
    rawT[i] = t;
    const c = Math.max(0, Math.cos(t));
    const s = Math.max(0, Math.sin(t));
    rawU[i] = Math.pow(c, invP);
    rawV[i] = Math.pow(s, invP);
    if (i > 0) {
      const du = rawU[i]! - rawU[i - 1]!;
      const dv = rawV[i]! - rawV[i - 1]!;
      arc[i] = arc[i - 1]! + Math.hypot(du, dv);
    }
  }

  const totalLen = arc[dense]!;
  const out: CornerSample[] = [];
  let cursor = 0;

  for (let k = 0; k <= segments; k++) {
    if (k === 0) {
      out.push({ u: 1, v: 0, nu: 1, nv: 0 });
      continue;
    }
    if (k === segments) {
      out.push({ u: 0, v: 1, nu: 0, nv: 1 });
      continue;
    }
    const target = (k / segments) * totalLen;
    while (cursor < dense - 1 && arc[cursor + 1]! < target) cursor++;
    const segLen = Math.max(1e-12, arc[cursor + 1]! - arc[cursor]!);
    const alpha = (target - arc[cursor]!) / segLen;
    const t = rawT[cursor]! + alpha * (rawT[cursor + 1]! - rawT[cursor]!);
    const c = Math.max(0, Math.cos(t));
    const s = Math.max(0, Math.sin(t));
    const u = Math.pow(c, invP);
    const v = Math.pow(s, invP);
    // Exact analytical gradient of u^p + v^p = 1: (u^(p-1), v^(p-1))
    const gu = Math.pow(u, exponent - 1);
    const gv = Math.pow(v, exponent - 1);
    const gl = Math.hypot(gu, gv) || 1;
    out.push({ u, v, nu: gu / gl, nv: gv / gl });
  }

  return out;
}

/**
 * Generates a counter-clockwise closed G2 continuous squircle contour centered at (0, 0).
 * Straight side edges meet local superellipse corners with zero curvature discontinuity.
 */
export function squircleContour(opts: {
  width: number;
  height: number;
  cornerRadius: number;
  exponent?: number;
  pullbackRatio?: number;
  segmentsPerCorner?: number;
  straightSubdivisions?: number;
}): ContourPoint[] {
  const {
    width,
    height,
    cornerRadius,
    exponent = 2.85,
    pullbackRatio = 1.356,
    segmentsPerCorner = 36,
    straightSubdivisions = 8,
  } = opts;

  const hw = width / 2;
  const hh = height / 2;
  const pullback = Math.min(cornerRadius * pullbackRatio, hw * 0.96, hh * 0.96);
  const cx = hw - pullback;
  const cy = hh - pullback;

  const q = sampleQuarterSuperellipse(exponent, segmentsPerCorner);
  const pts: ContourPoint[] = [];

  const push = (x: number, y: number, nx: number, ny: number) => {
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(x - prev.x, y - prev.y) < 1e-9) return;
    pts.push({ x, y, nx, ny, s: 0 });
  };

  const pushStraight = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    for (let i = 1; i < straightSubdivisions; i++) {
      const f = i / straightSubdivisions;
      push(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, nx, ny);
    }
  };

  // Start on right edge moving CCW:
  // 1. Top-Right corner: (hw, cy) -> (cx, hh)
  for (let i = 0; i < q.length; i++) {
    const p = q[i]!;
    push(cx + pullback * p.u, cy + pullback * p.v, p.nu, p.nv);
  }
  // 2. Top straight edge: (cx, hh) -> (-cx, hh)
  pushStraight(cx, hh, -cx, hh, 0, 1);

  // 3. Top-Left corner: (-cx, hh) -> (-hw, cy) (reverse of quarter, mirrored in X)
  for (let i = q.length - 1; i >= 0; i--) {
    const p = q[i]!;
    push(-cx - pullback * p.u, cy + pullback * p.v, -p.nu, p.nv);
  }
  // 4. Left straight edge: (-hw, cy) -> (-hw, -cy)
  pushStraight(-hw, cy, -hw, -cy, -1, 0);

  // 5. Bottom-Left corner: (-hw, -cy) -> (-cx, -hh) (mirrored in X and Y)
  for (let i = 0; i < q.length; i++) {
    const p = q[i]!;
    push(-cx - pullback * p.u, -cy - pullback * p.v, -p.nu, -p.nv);
  }
  // 6. Bottom straight edge: (-cx, -hh) -> (cx, -hh)
  pushStraight(-cx, -hh, cx, -hh, 0, -1);

  // 7. Bottom-Right corner: (cx, -hh) -> (hw, -cy) (reverse of quarter, mirrored in Y)
  for (let i = q.length - 1; i >= 0; i--) {
    const p = q[i]!;
    push(cx + pullback * p.u, -cy - pullback * p.v, p.nu, -p.nv);
  }
  // 8. Right straight edge: (hw, -cy) -> (hw, cy)
  pushStraight(hw, -cy, hw, cy, 1, 0);

  // Remove closing duplicate if identical to point 0
  if (pts.length > 2 && Math.hypot(pts[pts.length - 1]!.x - pts[0]!.x, pts[pts.length - 1]!.y - pts[0]!.y) < 1e-9) {
    pts.pop();
  }

  return computeArcLengths(pts);
}

/**
 * Parallel curve offset along exact outward unit normals.
 * Preserves G2 continuity and guarantees mathematically uniform bezel thickness around every corner.
 */
export function offsetContour(base: readonly ContourPoint[], delta: number): ContourPoint[] {
  const out = base.map((p) => ({
    x: p.x + p.nx * delta,
    y: p.y + p.ny * delta,
    nx: p.nx,
    ny: p.ny,
    s: 0,
  }));
  return computeArcLengths(out);
}

function computeArcLengths(pts: ContourPoint[]): ContourPoint[] {
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      acc += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    }
    pts[i]!.s = acc;
  }
  return pts;
}

export function contourPerimeter(pts: readonly ContourPoint[]): number {
  if (pts.length < 2) return 0;
  const last = pts[pts.length - 1]!;
  const first = pts[0]!;
  return last.s + Math.hypot(first.x - last.x, first.y - last.y);
}

/** Converts a closed CCW contour into a THREE.Shape. */
export function contourToShape(pts: readonly ContourPoint[]): THREE.Shape {
  const shape = new THREE.Shape();
  if (!pts.length) return shape;
  shape.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i]!.x, pts[i]!.y);
  shape.closePath();
  return shape;
}

/** Converts a closed contour into a clockwise THREE.Path suitable for Shape.holes. */
export function contourToHole(pts: readonly ContourPoint[]): THREE.Path {
  const path = new THREE.Path();
  if (!pts.length) return path;
  const last = pts.length - 1;
  path.moveTo(pts[last]!.x, pts[last]!.y);
  for (let i = last - 1; i >= 0; i--) path.lineTo(pts[i]!.x, pts[i]!.y);
  path.closePath();
  return path;
}

/**
 * Generates a CSS `polygon(...)` clip path in percentage coordinates for a DOM container of size
 * (boxWidth × boxHeight) centered on the contour origin (with +Y up in contour -> +Y down in CSS).
 */
export function contourToCssPolygon(pts: readonly ContourPoint[], boxWidth: number, boxHeight: number): string {
  const coords = pts.map((p) => {
    const px = ((p.x / boxWidth) + 0.5) * 100;
    const py = (0.5 - (p.y / boxHeight)) * 100;
    return `${px.toFixed(3)}% ${py.toFixed(3)}%`;
  });
  return `polygon(${coords.join(', ')})`;
}
