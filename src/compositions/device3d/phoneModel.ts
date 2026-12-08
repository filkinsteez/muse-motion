import * as THREE from 'three';
import type { Phone3DFinish } from '../../engine/schema';
import { createPhoneMaterials, type PhoneMaterialSet } from './materials';
import { MM, PHONE_DIMS } from './specs';
import {
  contourPerimeter,
  contourToHole,
  contourToShape,
  offsetContour,
  squircleContour,
  type ContourPoint,
} from './squircle';

export type ScreenMappingMode = 'texture' | 'dom-holdout';
export type ScreenImageFit = 'cover' | 'contain' | 'top';

export interface Phone3DAssembly {
  root: THREE.Group;
  oledMesh: THREE.Mesh;
  materials: PhoneMaterialSet;
  /** Exact 4 local-space corners of the OLED aperture [TL, TR, BR, BL] for DOM homography. */
  screenCornersLocal: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** Screen contour points in local space (for DOM clip path generation). */
  screenContour: ContourPoint[];
  /** Switch titanium finish instantaneously without rebuilding geometry. */
  setFinish: (finish: Phone3DFinish) => void;
  /** Toggle between texture-mapped OLED (image/video) and depth-only cutout (live DOM thread). */
  setScreenMode: (mode: ScreenMappingMode) => void;
  /** Bind a texture to the OLED display mesh with exact fit ('top' | 'cover' | 'contain'). */
  setScreenTexture: (texture: THREE.Texture | null, fit?: ScreenImageFit, imgWidth?: number, imgHeight?: number) => void;
  dispose: () => void;
}

interface ProfileStation {
  /** Radial offset relative to the outer body silhouette (<= 0 moves inward, > 0 crowns slightly). */
  r: number;
  /** Z coordinate in world units. */
  z: number;
  /** Smooth analytical normal in the (r, z) cross-section plane. */
  nr: number;
  nz: number;
  /** Cumulative distance along profile for V UV coordinate. */
  v: number;
}

/**
 * Builds the ergonomic contoured cross-section of a Grade-5 titanium flagship rail:
 * back lip -> curved 1.15mm back chamfer -> subtly crowned flat side wall -> curved 1.15mm front chamfer -> front glass lip.
 */
function buildFrameProfile(): ProfileStation[] {
  const halfD = PHONE_DIMS.halfDepth; // 4.125 mm
  const metalInset = PHONE_DIMS.metalBorder; // 1.06 mm
  const zBackGlass = PHONE_DIMS.zBackGlass;
  const chamferZ = 1.18 * MM; // vertical extent of curved front/back chamfer
  const chamferR = 1.04 * MM; // inward reach of chamfer from outer rail to glass lip
  const crown = 0.032 * MM; // gentle 32-micron barrel crown across the side rail

  const raw: { r: number; z: number }[] = [];

  // 1. Back glass seat lip (tucks cleanly under matte back glass edge)
  raw.push({ r: -(metalInset + 0.16 * MM), z: zBackGlass - 0.01 * MM });
  raw.push({ r: -metalInset, z: -halfD + 0.02 * MM });
  raw.push({ r: -chamferR, z: -halfD });

  // 2. Smooth 8-segment curved back chamfer: (-chamferR, -halfD) -> (0, -halfD + chamferZ)
  const chamferSegs = 8;
  for (let i = 1; i <= chamferSegs; i++) {
    const a = (i / chamferSegs) * (Math.PI / 2);
    // Superelliptical ergonomic blend (p = 2.2) so transition into side wall is silky smooth
    const c = Math.pow(Math.cos(a), 2 / 2.2);
    const s = Math.pow(Math.sin(a), 2 / 2.2);
    raw.push({
      r: -chamferR * c,
      z: -halfD + chamferZ * (1 - c) * 0.15 + chamferZ * s * 0.85,
    });
  }

  // Re-ensure exact clean curved arc for both back and front chamfers using quarter-ellipse
  raw.length = 0;
  raw.push({ r: -(metalInset + 0.22 * MM), z: zBackGlass });
  raw.push({ r: -metalInset, z: -halfD });
  for (let i = 1; i <= chamferSegs; i++) {
    const theta = (i / chamferSegs) * (Math.PI / 2);
    // Center of fillet ellipse at (r = -chamferR, z = -halfD + chamferZ)
    const r = -chamferR + chamferR * Math.sin(theta);
    const z = -halfD + chamferZ - chamferZ * Math.cos(theta);
    raw.push({ r, z });
  }

  // 3. Gently crowned side wall between back chamfer and front chamfer
  const wallSegs = 6;
  const zWall0 = -halfD + chamferZ;
  const zWall1 = halfD - chamferZ;
  for (let i = 1; i < wallSegs; i++) {
    const t = i / wallSegs;
    const z = zWall0 + (zWall1 - zWall0) * t;
    const r = crown * Math.sin(t * Math.PI);
    raw.push({ r, z });
  }

  // 4. Smooth 8-segment curved front chamfer: (0, halfD - chamferZ) -> (-chamferR, halfD)
  for (let i = 0; i <= chamferSegs; i++) {
    const theta = (i / chamferSegs) * (Math.PI / 2);
    const r = -chamferR + chamferR * Math.cos(theta);
    const z = halfD - chamferZ + chamferZ * Math.sin(theta);
    raw.push({ r, z });
  }

  // 5. Front glass cradle micro-lip down to the black bezel plane
  raw.push({ r: -metalInset, z: halfD });
  raw.push({ r: -(metalInset + 0.04 * MM), z: halfD - 0.07 * MM });
  raw.push({ r: -(metalInset + 0.16 * MM), z: PHONE_DIMS.zBezel });

  // Compute smooth analytical cross-section normals and cumulative profile length V
  const stations: ProfileStation[] = [];
  let accV = 0;
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!;
    if (i > 0) accV += Math.hypot(p.r - raw[i - 1]!.r, p.z - raw[i - 1]!.z);

    const prev = raw[Math.max(0, i - 1)]!;
    const next = raw[Math.min(raw.length - 1, i + 1)]!;
    const dr = next.r - prev.r;
    const dz = next.z - prev.z;
    // Outward normal to CCW cross-section advancing in +Z: (dz, -dr)
    const len = Math.hypot(dr, dz) || 1;
    stations.push({ r: p.r, z: p.z, nr: dz / len, nz: -dr / len, v: accV });
  }

  const totalV = Math.max(1e-6, accV);
  for (const s of stations) s.v /= totalV;
  return stations;
}

/**
 * Lofts a closed 2D G2 squircle contour through a 2D cross-section profile with analytical smooth
 * vertex normals and seamless arc-length UVs for longitudinal brushed titanium.
 */
function buildLoftedFrameGeometry(outerContour: readonly ContourPoint[], profile: readonly ProfileStation[]): THREE.BufferGeometry {
  const ringLen = outerContour.length;
  const profLen = profile.length;
  const perim = contourPerimeter(outerContour);
  const uRepeat = 6.0;

  // Duplicate seam column at i === ringLen for continuous U wrapping (0 -> uRepeat)
  const cols = ringLen + 1;
  const vertCount = cols * profLen;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < cols; i++) {
    const pt = outerContour[i % ringLen]!;
    const arc = i === ringLen ? perim : pt.s;
    const u = (arc / perim) * uRepeat;

    for (let j = 0; j < profLen; j++) {
      const st = profile[j]!;
      const idx = i * profLen + j;
      const x = pt.x + pt.nx * st.r;
      const y = pt.y + pt.ny * st.r;
      const z = st.z;

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      const nx = st.nr * pt.nx;
      const ny = st.nr * pt.ny;
      const nz = st.nz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      normals[idx * 3] = nx / nl;
      normals[idx * 3 + 1] = ny / nl;
      normals[idx * 3 + 2] = nz / nl;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = st.v;
    }
  }

  for (let i = 0; i < ringLen; i++) {
    for (let j = 0; j < profLen - 1; j++) {
      const a = i * profLen + j;
      const b = (i + 1) * profLen + j;
      const c = (i + 1) * profLen + (j + 1);
      const d = i * profLen + (j + 1);
      // Outward-facing CCW winding
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a narrow flush polymer antenna band break wrapping the straight rail cross-section.
 */
function buildAntennaBandGeometry(
  profile: readonly ProfileStation[],
  opts: { side: 'left' | 'right' | 'top' | 'bottom'; pos: number; bandWidth: number },
): THREE.BufferGeometry {
  // Only include exterior chamfer + side wall stations (skip internal glass seats)
  const extStations = profile.slice(2, profile.length - 2);
  const hw = opts.bandWidth / 2;
  const proud = 0.015 * MM; // 15 microns proud to prevent any z-fighting while reading 100% flush

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const n = extStations.length;
  const edgeHalfX = PHONE_DIMS.width / 2;
  const edgeHalfY = PHONE_DIMS.height / 2;

  for (let k = 0; k < 2; k++) {
    const along = opts.pos + (k === 0 ? -hw : hw);
    for (let j = 0; j < n; j++) {
      const st = extStations[j]!;
      const r = st.r + proud;
      let x = 0, y = 0, nx = 0, ny = 0;
      if (opts.side === 'left') {
        x = -edgeHalfX - r;
        y = along;
        nx = -st.nr;
        ny = 0;
      } else if (opts.side === 'right') {
        x = edgeHalfX + r;
        y = along;
        nx = st.nr;
        ny = 0;
      } else if (opts.side === 'top') {
        x = along;
        y = edgeHalfY + r;
        nx = 0;
        ny = st.nr;
      } else {
        x = along;
        y = -edgeHalfY - r;
        nx = 0;
        ny = -st.nr;
      }
      positions.push(x, y, st.z);
      const nl = Math.hypot(nx, ny, st.nz) || 1;
      normals.push(nx / nl, ny / nl, st.nz / nl);
    }
  }

  // Ensure outward CCW winding for each side
  const flip = opts.side === 'left' || opts.side === 'top';
  for (let j = 0; j < n - 1; j++) {
    const a = j;
    const b = n + j;
    const c = n + j + 1;
    const d = j + 1;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

/** Creates a 2D stadium/pill THREE.Shape centered at (0,0) with length along X and width along Y. */
function stadiumShape(length: number, width: number): THREE.Shape {
  const r = Math.min(width / 2, length / 2);
  const straight = Math.max(0, length / 2 - r);
  const s = new THREE.Shape();
  s.absarc(straight, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.absarc(-straight, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  s.closePath();
  return s;
}

/**
 * Builds a realistic machined side button: dark micro-gap recess collar + chamfered titanium pill cap.
 */
function buildMachinedSideButton(opts: {
  side: 'left' | 'right';
  centerY: number;
  length: number;
  thickness: number;
  protrusion: number;
  capMaterial: THREE.Material;
  recessMaterial: THREE.Material;
  geometries: THREE.BufferGeometry[];
}): THREE.Group {
  const group = new THREE.Group();
  const sign = opts.side === 'right' ? 1 : -1;
  const railX = sign * (PHONE_DIMS.width / 2 + 0.025 * MM);

  // 1. Recessed dark micro-gap collar flush with the rail
  const collarShape = stadiumShape(opts.length + 0.55 * MM, opts.thickness + 0.55 * MM);
  const collarGeo = new THREE.ExtrudeGeometry(collarShape, {
    depth: 0.35 * MM,
    bevelEnabled: false,
    curveSegments: 16,
  });
  // Extrude builds along +Z with pill length along X; rotate so length runs along Y and extrusion runs along ±X
  collarGeo.rotateY(sign > 0 ? Math.PI / 2 : -Math.PI / 2);
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, opts.recessMaterial);
  collar.position.set(railX - sign * 0.28 * MM, opts.centerY, 0);
  group.add(collar);
  opts.geometries.push(collarGeo);

  // 2. Chamfered brushed titanium button cap
  const bevel = 0.28 * MM;
  const capShape = stadiumShape(opts.length - bevel * 2, opts.thickness - bevel * 2);
  const capGeo = new THREE.ExtrudeGeometry(capShape, {
    depth: Math.max(0.1 * MM, opts.protrusion + 0.25 * MM - bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 18,
  });
  capGeo.rotateY(sign > 0 ? Math.PI / 2 : -Math.PI / 2);
  capGeo.rotateX(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, opts.capMaterial);
  cap.position.set(railX - sign * 0.25 * MM, opts.centerY, 0);
  group.add(cap);
  opts.geometries.push(capGeo);

  return group;
}

/**
 * Builds the flush recessed Camera Control capacitive sapphire button on the lower-right rail.
 */
function buildCameraControlInset(opts: {
  centerY: number;
  length: number;
  thickness: number;
  ringMaterial: THREE.Material;
  glassMaterial: THREE.Material;
  recessMaterial: THREE.Material;
  geometries: THREE.BufferGeometry[];
}): THREE.Group {
  const group = new THREE.Group();
  const railX = PHONE_DIMS.width / 2 + 0.025 * MM;

  // Outer micro-chamfered metallic surround ring
  const outer = stadiumShape(opts.length + 0.6 * MM, opts.thickness + 0.6 * MM);
  const inner = stadiumShape(opts.length, opts.thickness);
  outer.holes.push(inner);

  const ringGeo = new THREE.ExtrudeGeometry(outer, {
    depth: 0.14 * MM,
    bevelEnabled: true,
    bevelThickness: 0.06 * MM,
    bevelSize: 0.05 * MM,
    bevelSegments: 2,
    curveSegments: 16,
  });
  ringGeo.rotateY(Math.PI / 2);
  ringGeo.rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, opts.ringMaterial);
  ring.position.set(railX - 0.12 * MM, opts.centerY, 0);
  group.add(ring);
  opts.geometries.push(ringGeo);

  // Dark micro-gap border
  const gapGeo = new THREE.ExtrudeGeometry(stadiumShape(opts.length + 0.1 * MM, opts.thickness + 0.1 * MM), {
    depth: 0.1 * MM,
    bevelEnabled: false,
    curveSegments: 16,
  });
  gapGeo.rotateY(Math.PI / 2);
  gapGeo.rotateX(Math.PI / 2);
  const gap = new THREE.Mesh(gapGeo, opts.recessMaterial);
  gap.position.set(railX - 0.10 * MM, opts.centerY, 0);
  group.add(gap);
  opts.geometries.push(gapGeo);

  // Flush dark sapphire capacitive strip
  const padGeo = new THREE.ExtrudeGeometry(stadiumShape(opts.length - 0.28 * MM, opts.thickness - 0.28 * MM), {
    depth: 0.14 * MM,
    bevelEnabled: true,
    bevelThickness: 0.05 * MM,
    bevelSize: 0.05 * MM,
    bevelSegments: 2,
    curveSegments: 16,
  });
  padGeo.rotateY(Math.PI / 2);
  padGeo.rotateX(Math.PI / 2);
  const pad = new THREE.Mesh(padGeo, opts.glassMaterial);
  pad.position.set(railX - 0.11 * MM, opts.centerY, 0);
  group.add(pad);
  opts.geometries.push(padGeo);

  return group;
}

/**
 * Builds the bottom rail USB-C port recess, internal tongue, pentalobe fasteners, and drilled speaker grille holes.
 */
function buildBottomRailDetails(opts: {
  metalMaterial: THREE.Material;
  recessMaterial: THREE.Material;
  cavityMaterial: THREE.Material;
  geometries: THREE.BufferGeometry[];
}): THREE.Group {
  const group = new THREE.Group();
  const bottomY = -(PHONE_DIMS.height / 2 + 0.028 * MM);

  // 1. Machined silver/titanium USB-C chamfer ring
  const rimOuter = stadiumShape(9.1 * MM, 3.1 * MM);
  rimOuter.holes.push(stadiumShape(8.3 * MM, 2.35 * MM));
  const rimGeo = new THREE.ExtrudeGeometry(rimOuter, {
    depth: 0.12 * MM,
    bevelEnabled: true,
    bevelThickness: 0.05 * MM,
    bevelSize: 0.05 * MM,
    bevelSegments: 2,
    curveSegments: 16,
  });
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, opts.metalMaterial);
  rim.position.set(0, bottomY + 0.08 * MM, 0);
  group.add(rim);
  opts.geometries.push(rimGeo);

  // 2. Dark recessed USB-C port opening
  const portGeo = new THREE.ShapeGeometry(stadiumShape(8.35 * MM, 2.4 * MM), 16);
  portGeo.rotateX(Math.PI / 2);
  const port = new THREE.Mesh(portGeo, opts.cavityMaterial);
  port.position.set(0, bottomY - 0.015 * MM, 0);
  group.add(port);
  opts.geometries.push(portGeo);

  // 3. Internal USB-C tongue strip (subtle metallic center bar inside the dark port)
  const tongueGeo = new THREE.BoxGeometry(5.6 * MM, 0.08 * MM, 0.62 * MM);
  const tongue = new THREE.Mesh(tongueGeo, opts.recessMaterial);
  tongue.position.set(0, bottomY - 0.025 * MM, 0);
  group.add(tongue);
  opts.geometries.push(tongueGeo);

  // 4. Flanking pentalobe micro-fastener dots
  const screwGeo = new THREE.CircleGeometry(0.45 * MM, 16);
  screwGeo.rotateX(Math.PI / 2);
  opts.geometries.push(screwGeo);
  for (const sx of [-6.35 * MM, 6.35 * MM]) {
    const screw = new THREE.Mesh(screwGeo, opts.recessMaterial);
    screw.position.set(sx, bottomY - 0.018 * MM, 0);
    group.add(screw);
  }

  // 5. Drilled speaker & mic grille holes (3 on left, 5 on right — authentic flagship layout)
  const holeGeo = new THREE.CircleGeometry(0.54 * MM, 16);
  holeGeo.rotateX(Math.PI / 2);
  opts.geometries.push(holeGeo);

  const holeXs = [
    -11.2, -13.1, -15.0,
    11.2, 13.1, 15.0, 16.9, 18.8,
  ];
  for (const hx of holeXs) {
    const hole = new THREE.Mesh(holeGeo, opts.cavityMaterial);
    hole.position.set(hx * MM, bottomY - 0.02 * MM, 0);
    group.add(hole);
  }

  return group;
}

/**
 * Builds the front optical black glass bezel ring with an angled inner rim wall dropping cleanly
 * from `zBezel` down to `zOled` so there is ZERO parallax seam at any 3/4 angle.
 */
function buildFrontBezelGeometry(
  screenContour: readonly ContourPoint[],
  bezelOuterContour: readonly ContourPoint[],
): THREE.BufferGeometry {
  const n = screenContour.length;
  // Ring 0: bezel outer edge at zBezel
  // Ring 1: bezel inner edge at zBezel
  // Ring 2: OLED aperture edge at zOled (tightly seals the 0.145mm step down to the OLED plane)
  const zTop = PHONE_DIMS.zBezel;
  const zBot = PHONE_DIMS.zOled;

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  // Flat top bezel ring (Ring 0 -> Ring 1)
  for (let i = 0; i < n; i++) {
    const o = bezelOuterContour[i]!;
    const s = screenContour[i]!;
    positions.push(o.x, o.y, zTop);
    normals.push(0, 0, 1);
    positions.push(s.x, s.y, zTop);
    normals.push(0, 0, 1);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const o0 = i * 2;
    const s0 = i * 2 + 1;
    const o1 = next * 2;
    const s1 = next * 2 + 1;
    // CCW facing +Z: outer -> outerNext -> innerNext -> inner
    indices.push(o0, o1, s1, o0, s1, s0);
  }

  // Recessed inner aperture rim wall (from zTop down to zBot along screenContour)
  const baseIdx = n * 2;
  for (let i = 0; i < n; i++) {
    const s = screenContour[i]!;
    // Inward-facing normal (-nx, -ny, 0)
    positions.push(s.x, s.y, zTop);
    normals.push(-s.nx, -s.ny, 0);
    positions.push(s.x, s.y, zBot);
    normals.push(-s.nx, -s.ny, 0);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const t0 = baseIdx + i * 2;
    const b0 = baseIdx + i * 2 + 1;
    const t1 = baseIdx + next * 2;
    const b1 = baseIdx + next * 2 + 1;
    // Inward-facing winding (T x (-Z) = -N) so the recessed bezel wall is visible from inside the aperture
    indices.push(t0, t1, b1, t0, b1, b0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the flat OLED display squircle mesh with exact normalized [0..1] UVs spanning the
 * 393:852 aperture bounds.
 */
function buildOledGeometry(screenContour: readonly ContourPoint[]): THREE.BufferGeometry {
  const shape = contourToShape(screenContour);
  const geo = new THREE.ShapeGeometry(shape, 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);

  const sw = PHONE_DIMS.screenWidth;
  const sh = PHONE_DIMS.screenHeight;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = (x + sw / 2) / sw;
    uvs[i * 2 + 1] = (y + sh / 2) / sh;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.translate(0, 0, PHONE_DIMS.zOled);
  return geo;
}

/**
 * Builds the separate Front Cover Glass mesh sitting 0.35 mm ahead of the OLED plane,
 * with a flat crystal center (aEdgeMask = 0) and a subtle 0.38mm 2.5D curved perimeter
 * micro-bevel (aEdgeMask = 1) that catches crisp studio highlights along the glass rim.
 */
function buildCoverGlassGeometry(
  screenContour: readonly ContourPoint[],
  glassOuterContour: readonly ContourPoint[],
): THREE.BufferGeometry {
  const zFlat = PHONE_DIMS.zFrontGlass;
  const zRim = PHONE_DIMS.zFrontGlass - 0.08 * MM;
  const innerGlassContour = offsetContour(glassOuterContour, -0.38 * MM);

  // 1. Flat center plate covering innerGlassContour
  const flatGeo = new THREE.ShapeGeometry(contourToShape(innerGlassContour), 1);
  const flatPos = flatGeo.getAttribute('position') as THREE.BufferAttribute;
  const flatCount = flatPos.count;

  const n = glassOuterContour.length;
  const totalVerts = flatCount + n * 2;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const edgeMask = new Float32Array(totalVerts);
  const indices: number[] = [];

  for (let i = 0; i < flatCount; i++) {
    positions[i * 3] = flatPos.getX(i);
    positions[i * 3 + 1] = flatPos.getY(i);
    positions[i * 3 + 2] = zFlat;
    normals[i * 3] = 0;
    normals[i * 3 + 1] = 0;
    normals[i * 3 + 2] = 1;
    edgeMask[i] = 0;
  }

  const flatIndex = flatGeo.getIndex();
  if (flatIndex) {
    for (let i = 0; i < flatIndex.count; i++) indices.push(flatIndex.getX(i));
  } else {
    for (let i = 0; i < flatCount; i++) indices.push(i);
  }
  flatGeo.dispose();

  // 2. Curved 2.5D perimeter bevel strip around the glass edge
  const bevelTilt = 0.32; // ~18° outward tilt at the glass perimeter edge
  const bevelZ = Math.sqrt(1 - bevelTilt * bevelTilt);
  for (let i = 0; i < n; i++) {
    const inner = innerGlassContour[i]!;
    const outer = glassOuterContour[i]!;
    const i0 = flatCount + i * 2;
    const i1 = i0 + 1;

    positions[i0 * 3] = inner.x;
    positions[i0 * 3 + 1] = inner.y;
    positions[i0 * 3 + 2] = zFlat;
    normals[i0 * 3] = 0;
    normals[i0 * 3 + 1] = 0;
    normals[i0 * 3 + 2] = 1;
    edgeMask[i0] = 0.0;

    positions[i1 * 3] = outer.x;
    positions[i1 * 3 + 1] = outer.y;
    positions[i1 * 3 + 2] = zRim;
    normals[i1 * 3] = outer.nx * bevelTilt;
    normals[i1 * 3 + 1] = outer.ny * bevelTilt;
    normals[i1 * 3 + 2] = bevelZ;
    edgeMask[i1] = 1.0;
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const a = flatCount + i * 2;
    const b = a + 1;
    const c = flatCount + next * 2 + 1;
    const d = flatCount + next * 2;
    // CCW facing +Z: outer -> outerNext -> innerNext -> inner
    indices.push(b, c, d, b, d, a);
  }

  // Silence unused param warning (screenContour kept in signature for symmetry/future cutout tweaks)
  void screenContour;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aEdgeMask', new THREE.BufferAttribute(edgeMask, 1));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the Dynamic Island pill (matte black glass + recessed TrueDepth camera barrel & AR-coated optic).
 */
function buildDynamicIsland(opts: {
  pillMaterial: THREE.Material;
  barrelMaterial: THREE.Material;
  opticMaterial: THREE.Material;
  geometries: THREE.BufferGeometry[];
}): THREE.Group {
  const group = new THREE.Group();
  const w = PHONE_DIMS.islandWidth;
  const h = PHONE_DIMS.islandHeight;
  const cy = PHONE_DIMS.screenHeight / 2 - PHONE_DIMS.islandTopInset - h / 2;

  // Matte black Dynamic Island pill
  const pillGeo = new THREE.ShapeGeometry(stadiumShape(w, h), 28);
  const pill = new THREE.Mesh(pillGeo, opts.pillMaterial);
  pill.position.set(0, cy, PHONE_DIMS.zIsland);
  pill.renderOrder = 4;
  group.add(pill);
  opts.geometries.push(pillGeo);

  // Recessed TrueDepth front camera lens on the right side of the pill
  const lensX = w / 2 - h / 2 - 0.15 * MM;

  const barrelGeo = new THREE.RingGeometry(1.02 * MM, 1.58 * MM, 28);
  const barrel = new THREE.Mesh(barrelGeo, opts.barrelMaterial);
  barrel.position.set(lensX, cy, PHONE_DIMS.zIsland + 0.015 * MM);
  barrel.renderOrder = 5;
  group.add(barrel);
  opts.geometries.push(barrelGeo);

  // Subtle curved sapphire AR lens dome (glints delicately only at 3/4 grazing angle!)
  const domeGeo = new THREE.SphereGeometry(1.05 * MM, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.28);
  domeGeo.rotateX(Math.PI / 2);
  domeGeo.scale(1, 1, 0.22);
  const optic = new THREE.Mesh(domeGeo, opts.opticMaterial);
  optic.position.set(lensX, cy, PHONE_DIMS.zIsland + 0.01 * MM);
  optic.renderOrder = 6;
  group.add(optic);
  opts.geometries.push(domeGeo);

  return group;
}

/**
 * Applies aspect-accurate UV mapping ('top' | 'cover' | 'contain') on a THREE.Texture mapped to
 * the exact 393:852 OLED display aperture.
 */
export function applyScreenTextureFit(
  texture: THREE.Texture,
  fit: ScreenImageFit,
  imgWidth?: number,
  imgHeight?: number,
): void {
  const screenAspect = PHONE_DIMS.screenWidth / PHONE_DIMS.screenHeight;
  const srcW = imgWidth || (texture.image as { width?: number; videoWidth?: number } | undefined)?.width || (texture.image as { videoWidth?: number } | undefined)?.videoWidth;
  const srcH = imgHeight || (texture.image as { height?: number; videoHeight?: number } | undefined)?.height || (texture.image as { videoHeight?: number } | undefined)?.videoHeight;

  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.center.set(0, 0);

  if (!srcW || !srcH) {
    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);
    return;
  }

  const imgAspect = srcW / srcH;
  if (Math.abs(imgAspect - screenAspect) < 1e-4) {
    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);
    return;
  }

  if (fit === 'top') {
    // Fit width cleanly and anchor the top edge (v = 1); taller images run off the bottom.
    const visibleHeightRatio = imgAspect / screenAspect;
    texture.repeat.set(1, visibleHeightRatio);
    texture.offset.set(0, 1 - visibleHeightRatio);
  } else if (fit === 'cover') {
    if (imgAspect > screenAspect) {
      const rx = screenAspect / imgAspect;
      texture.repeat.set(rx, 1);
      texture.offset.set((1 - rx) / 2, 0);
    } else {
      const ry = imgAspect / screenAspect;
      texture.repeat.set(1, ry);
      texture.offset.set(0, (1 - ry) / 2);
    }
  } else {
    // 'contain'
    if (imgAspect > screenAspect) {
      const ry = imgAspect / screenAspect;
      texture.repeat.set(1, ry);
      texture.offset.set(0, (1 - ry) / 2);
    } else {
      const rx = screenAspect / imgAspect;
      texture.repeat.set(rx, 1);
      texture.offset.set((1 - rx) / 2, 0);
    }
  }
}

/**
 * Constructs the complete multi-part CAD-grade procedural flagship phone assembly.
 * Zero Apple logos, zero third-party marks.
 */
export function createProceduralPhone(maxAnisotropy = 8): Phone3DAssembly {
  const root = new THREE.Group();
  root.name = 'ProceduralFlagshipPhone';

  const materials = createPhoneMaterials(maxAnisotropy);
  const geometries: THREE.BufferGeometry[] = [];

  // Concentric G2 continuous squircle contours (exact uniform border thickness around all 4 corners!)
  const screenContour = squircleContour({
    width: PHONE_DIMS.screenWidth,
    height: PHONE_DIMS.screenHeight,
    cornerRadius: PHONE_DIMS.screenCornerRadius,
    exponent: PHONE_DIMS.squircleExponent,
    pullbackRatio: PHONE_DIMS.squirclePullbackRatio,
    segmentsPerCorner: 36,
    straightSubdivisions: 8,
  });
  const bezelOuterContour = offsetContour(screenContour, PHONE_DIMS.blackBezel + 0.05 * MM);
  const glassOuterContour = offsetContour(screenContour, PHONE_DIMS.blackBezel + 0.02 * MM);
  const outerContour = offsetContour(screenContour, PHONE_DIMS.totalBorder);
  const backGlassContour = offsetContour(outerContour, -(PHONE_DIMS.metalBorder + 0.04 * MM));

  // 1. Recessed OLED display mesh (renderOrder 0 in holdout mode so it masks the chassis behind it!)
  const oledGeo = buildOledGeometry(screenContour);
  const oledMesh = new THREE.Mesh(oledGeo, materials.oledTexture);
  oledMesh.name = 'OLED_Display';
  oledMesh.renderOrder = 0;
  root.add(oledMesh);
  geometries.push(oledGeo);

  // 2. Sculpted brushed titanium outer chassis rail
  const profile = buildFrameProfile();
  const frameGeo = buildLoftedFrameGeometry(outerContour, profile);
  const frameMesh = new THREE.Mesh(frameGeo, materials.titanium);
  frameMesh.name = 'Titanium_Frame';
  frameMesh.renderOrder = 2;
  root.add(frameMesh);
  geometries.push(frameGeo);

  // 3. Clean matte satin back glass plate (zero logos/text)
  const backShape = contourToShape(backGlassContour);
  const backGeo = new THREE.ShapeGeometry(backShape, 1);
  // Flip to face -Z
  backGeo.rotateY(Math.PI);
  backGeo.translate(0, 0, PHONE_DIMS.zBackGlass);
  const backMesh = new THREE.Mesh(backGeo, materials.backGlass);
  backMesh.name = 'Back_Glass';
  backMesh.renderOrder = 2;
  root.add(backMesh);
  geometries.push(backGeo);

  // 4. Flush polymer antenna band breaks (6 bands around left/right/top/bottom rails)
  const antennaDefs: { side: 'left' | 'right' | 'top' | 'bottom'; pos: number }[] = [
    { side: 'left', pos: 57.5 * MM },
    { side: 'left', pos: -57.5 * MM },
    { side: 'right', pos: 57.5 * MM },
    { side: 'right', pos: -57.5 * MM },
    { side: 'top', pos: 18.5 * MM },
    { side: 'bottom', pos: -20.5 * MM },
  ];
  for (const def of antennaDefs) {
    const aGeo = buildAntennaBandGeometry(profile, { ...def, bandWidth: 1.65 * MM });
    const aMesh = new THREE.Mesh(aGeo, materials.antenna);
    aMesh.renderOrder = 2;
    root.add(aMesh);
    geometries.push(aGeo);
  }

  // 5. Precision machined side buttons (Action + Vol Up/Down on left; Power + flush Camera Control on right)
  const leftButtons = [
    { centerY: 46.8 * MM, length: 6.8 * MM, thickness: 2.35 * MM, protrusion: 0.62 * MM }, // Action
    { centerY: 32.8 * MM, length: 11.4 * MM, thickness: 2.35 * MM, protrusion: 0.66 * MM }, // Vol Up
    { centerY: 18.2 * MM, length: 11.4 * MM, thickness: 2.35 * MM, protrusion: 0.66 * MM }, // Vol Down
  ];
  for (const b of leftButtons) {
    const btn = buildMachinedSideButton({
      side: 'left',
      ...b,
      capMaterial: materials.button,
      recessMaterial: materials.recess,
      geometries,
    });
    btn.traverse((o) => { o.renderOrder = 2; });
    root.add(btn);
  }

  const powerBtn = buildMachinedSideButton({
    side: 'right',
    centerY: 26.8 * MM,
    length: 17.4 * MM,
    thickness: 2.35 * MM,
    protrusion: 0.66 * MM,
    capMaterial: materials.button,
    recessMaterial: materials.recess,
    geometries,
  });
  powerBtn.traverse((o) => { o.renderOrder = 2; });
  root.add(powerBtn);

  const cameraControl = buildCameraControlInset({
    centerY: -22.2 * MM,
    length: 15.2 * MM,
    thickness: 2.45 * MM,
    ringMaterial: materials.button,
    glassMaterial: materials.cameraControlGlass,
    recessMaterial: materials.recess,
    geometries,
  });
  cameraControl.traverse((o) => { o.renderOrder = 2; });
  root.add(cameraControl);

  // 6. Bottom rail USB-C port recess + drilled speaker holes
  const bottomCavityMat = new THREE.MeshBasicMaterial({ color: 0x070709 });
  const bottomDetails = buildBottomRailDetails({
    metalMaterial: materials.button,
    recessMaterial: materials.recess,
    cavityMaterial: bottomCavityMat,
    geometries,
  });
  bottomDetails.traverse((o) => { o.renderOrder = 3; });
  root.add(bottomDetails);

  // 7. Front optical black glass bezel ring (with recessed inner wall meeting zOled)
  const bezelGeo = buildFrontBezelGeometry(screenContour, bezelOuterContour);
  const bezelMesh = new THREE.Mesh(bezelGeo, materials.blackBezel);
  bezelMesh.name = 'Front_Bezel';
  bezelMesh.renderOrder = 3;
  root.add(bezelMesh);
  geometries.push(bezelGeo);

  // 8. Top bezel acoustic earpiece micro-slit (subtle dark machined rim + recessed speaker slot)
  const slitRimMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.5, roughness: 0.45 });
  const slitRimGeo = new THREE.ShapeGeometry(stadiumShape(14.2 * MM, 1.05 * MM), 12);
  const slitRimMesh = new THREE.Mesh(slitRimGeo, slitRimMat);
  slitRimMesh.position.set(0, PHONE_DIMS.screenHeight / 2 + PHONE_DIMS.blackBezel * 0.62, PHONE_DIMS.zBezel + 0.02 * MM);
  slitRimMesh.renderOrder = 4;
  root.add(slitRimMesh);
  geometries.push(slitRimGeo);

  const slitGeo = new THREE.ShapeGeometry(stadiumShape(13.6 * MM, 0.72 * MM), 12);
  const slitMesh = new THREE.Mesh(slitGeo, bottomCavityMat);
  slitMesh.position.set(0, PHONE_DIMS.screenHeight / 2 + PHONE_DIMS.blackBezel * 0.62, PHONE_DIMS.zBezel + 0.03 * MM);
  slitMesh.renderOrder = 4;
  root.add(slitMesh);
  geometries.push(slitGeo);

  // 9. Dynamic Island + recessed TrueDepth sapphire camera optic
  const island = buildDynamicIsland({
    pillMaterial: materials.dynamicIsland,
    barrelMaterial: materials.lensBarrel,
    opticMaterial: materials.lensOptic,
    geometries,
  });
  root.add(island);

  // 10. Separate Front Cover Glass sitting 0.35 mm in front of OLED (physical Fresnel specular sheen)
  const coverGlassGeo = buildCoverGlassGeometry(screenContour, glassOuterContour);
  const coverGlassMesh = new THREE.Mesh(coverGlassGeo, materials.coverGlass);
  coverGlassMesh.name = 'Front_Cover_Glass';
  coverGlassMesh.renderOrder = 10;
  root.add(coverGlassMesh);
  geometries.push(coverGlassGeo);

  // 4 exact local-space corners of the OLED aperture [TL, TR, BR, BL]
  const hw = PHONE_DIMS.screenWidth / 2;
  const hh = PHONE_DIMS.screenHeight / 2;
  const zOled = PHONE_DIMS.zOled;
  const screenCornersLocal: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-hw, hh, zOled),
    new THREE.Vector3(hw, hh, zOled),
    new THREE.Vector3(hw, -hh, zOled),
    new THREE.Vector3(-hw, -hh, zOled),
  ];

  let currentMode: ScreenMappingMode = 'texture';

  const setScreenMode = (mode: ScreenMappingMode) => {
    currentMode = mode;
    if (mode === 'dom-holdout') {
      oledMesh.material = materials.oledHoldout;
      oledMesh.renderOrder = 0;
    } else {
      oledMesh.material = materials.oledTexture;
      oledMesh.renderOrder = 1;
    }
  };

  const setScreenTexture = (
    texture: THREE.Texture | null,
    fit: ScreenImageFit = 'top',
    imgWidth?: number,
    imgHeight?: number,
  ) => {
    if (texture) {
      applyScreenTextureFit(texture, fit, imgWidth, imgHeight);
      materials.oledTexture.map = texture;
      materials.oledTexture.color.setHex(0xffffff);
    } else {
      materials.oledTexture.map = null;
      materials.oledTexture.color.setHex(0x050507);
    }
    materials.oledTexture.needsUpdate = true;
    if (currentMode === 'texture') {
      oledMesh.material = materials.oledTexture;
    }
  };

  // Silence unused import helper check (contourToHole is exported for squircle cutouts)
  void contourToHole;

  return {
    root,
    oledMesh,
    materials,
    screenCornersLocal,
    screenContour,
    setFinish: (finish) => materials.applyFinish(finish),
    setScreenMode,
    setScreenTexture,
    dispose: () => {
      for (const g of geometries) g.dispose();
      bottomCavityMat.dispose();
      slitRimMat.dispose();
      materials.dispose();
    },
  };
}
