import { clamp } from '../../engine/easing';
import type { TransitionDirection } from '../../engine/schema';
import {
  DEFAULT_TRANSITION_WARP,
  MAX_OPTICAL_FOV_RAD,
  opticalRadialRatio,
  REFERENCE_HALF_DIAG_PX,
  type BeatTransitionSample,
} from './lensWarp';

/** Canonical reference FOV baked into normalized displacement maps (matches default 65% warp exactly). */
export const WARP_MAP_REF_FOV_RAD = DEFAULT_TRANSITION_WARP * MAX_OPTICAL_FOV_RAD;

/** Max side length of baked displacement textures (bilinearly filtered by Skia GPU to full viewport). */
export const WARP_MAP_MAX_DIM = 160;
const WARP_MAP_MIN_DIM = 32;
const WARP_MAP_CACHE_LIMIT = 32;
const FOCUS_QUANT_STEPS = 200; // 0.5% focus granularity
const MIN_VISIBLE_FE_SCALE_PX = 0.05;
const MIN_VISIBLE_CA_PX = 0.25;

export interface OpticalWarpMap {
  readonly key: string;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly direction: TransitionDirection;
  readonly focusX: number;
  readonly focusY: number;
  /** Maximum normalized half-diagonal radius among the 4 viewport corners from (focusX, focusY). */
  readonly rMax: number;
  /** Maximum reference pixel displacement magnitude encoded into [1..255] around neutral 128. */
  readonly peakRefPx: number;
  /** Reference corner ratio for 'out' normalization (`opticalRadialRatio(rMax, WARP_MAP_REF_FOV_RAD, 'out')`). */
  readonly refMaxRatio: number;
  /** Synchronous RFC-2083 PNG data URI (`data:image/png;base64,...`) ready for `<feImage href={...} />`. */
  readonly dataUrl: string;
}

export interface OpticalWarpFilterSpec {
  readonly map: OpticalWarpMap;
  /** CSS scale applied to the beat subtree around `(focusX, focusY)` before optical displacement. */
  readonly preScale: number;
  /** Primary `<feDisplacementMap scale>` in viewport CSS pixels. */
  readonly feScale: number;
  /** Exact sub-pixel `<feOffset>` compensating for 8-bit neutral byte `128` (`feScale / 510`). */
  readonly neutralOffsetPx: number;
  /** Subtle RGB lateral chromatic dispersion on peak opaque warp frames (disabled on alpha overlays). */
  readonly useChromaticAb: boolean;
  readonly feScaleR: number;
  readonly feScaleB: number;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start = 0, length = bytes.length - start): number {
  let c = 0xffffffff;
  const end = start + length;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 4 + data.length);
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * Pure, synchronous, zero-dependency RFC-2083 8-bit RGB PNG encoder using uncompressed zlib DEFLATE
 * blocks. Deterministic across browsers and Node/Vitest without touching `<canvas>`.
 */
export function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const rowBytes = width * 3;
  const expectedRgb = rowBytes * height;
  if (width <= 0 || height <= 0 || rgb.length !== expectedRgb) {
    throw new Error(`Invalid RGB buffer: expected ${expectedRgb} bytes for ${width}x${height}, got ${rgb.length}`);
  }

  // Raw PNG scanlines: 1 filter byte (0 = None) + width*3 RGB bytes per row.
  const raw = new Uint8Array(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (1 + rowBytes);
    raw[dstOff] = 0;
    raw.set(rgb.subarray(y * rowBytes, (y + 1) * rowBytes), dstOff + 1);
  }

  // Wrap raw scanlines in a valid zlib stream with stored (uncompressed) DEFLATE blocks (<= 65535 B each).
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78; // CMF: DEFLATE, 32K window
  zlib[1] = 0x01; // FLG: no dict, check bits valid (0x7801 % 31 === 0)
  let zOff = 2;
  let rOff = 0;
  for (let bi = 0; bi < blockCount; bi++) {
    const remaining = raw.length - rOff;
    const len = Math.min(maxBlock, remaining);
    const isFinal = bi === blockCount - 1 ? 1 : 0;
    zlib[zOff++] = isFinal; // BFINAL | BTYPE=00 (stored)
    zlib[zOff++] = len & 0xff;
    zlib[zOff++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[zOff++] = nlen & 0xff;
    zlib[zOff++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(rOff, rOff + len), zOff);
    zOff += len;
    rOff += len;
  }
  writeU32BE(zlib, zOff, adler32(raw));

  const ihdrData = new Uint8Array(13);
  writeU32BE(ihdrData, 0, width);
  writeU32BE(ihdrData, 4, height);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type: Truecolor RGB
  ihdrData[10] = 0; // compression: DEFLATE
  ihdrData[11] = 0; // filter method
  ihdrData[12] = 0; // interlace: none

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = makePngChunk('IHDR', ihdrData);
  const idat = makePngChunk('IDAT', zlib);
  const iend = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(signature.length + ihdr.length + idat.length + iend.length);
  let off = 0;
  out.set(signature, off);
  off += signature.length;
  out.set(ihdr, off);
  off += ihdr.length;
  out.set(idat, off);
  off += idat.length;
  out.set(iend, off);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
  }
  return btoa(binary);
}

function clampEven(n: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, Math.round(n)));
  return clamped % 2 === 0 ? clamped : clamped + 1 <= max ? clamped + 1 : clamped - 1;
}

function quantizeFocus(value: number): number {
  return Math.round(clamp(value, 0, 1) * FOCUS_QUANT_STEPS) / FOCUS_QUANT_STEPS;
}

/** Computes aspect-matched even dimensions for a displacement map texture. */
export function warpMapDimensions(viewportWidth: number, viewportHeight: number): { mapWidth: number; mapHeight: number } {
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);
  if (vw >= vh) {
    return {
      mapWidth: WARP_MAP_MAX_DIM,
      mapHeight: clampEven((WARP_MAP_MAX_DIM * vh) / vw, WARP_MAP_MIN_DIM, WARP_MAP_MAX_DIM),
    };
  }
  return {
    mapWidth: clampEven((WARP_MAP_MAX_DIM * vw) / vh, WARP_MAP_MIN_DIM, WARP_MAP_MAX_DIM),
    mapHeight: WARP_MAP_MAX_DIM,
  };
}

/**
 * Computes raw reference pixel displacements `(dx, dy)` and peak amplitude for an optical warp map.
 * Every sample maps `(x, y) -> (x + dx, y + dy)` strictly inside `[0, width] × [0, height]` for BOTH
 * `'in'` (Reverse Lens Distortion) and `'out'` (normalized Barrel Pull-Out).
 */
export function computeOpticalWarpField(opts: {
  width: number;
  height: number;
  direction: TransitionDirection;
  focusX: number;
  focusY: number;
}): {
  mapWidth: number;
  mapHeight: number;
  rMax: number;
  refMaxRatio: number;
  peakRefPx: number;
  rgb: Uint8Array;
} {
  const vw = Math.max(1, opts.width);
  const vh = Math.max(1, opts.height);
  const fx = clamp(opts.focusX, 0, 1);
  const fy = clamp(opts.focusY, 0, 1);
  const fxPx = fx * vw;
  const fyPx = fy * vh;
  const halfDiag = 0.5 * Math.hypot(vw, vh);

  const maxCornerDx = Math.max(fxPx, vw - fxPx);
  const maxCornerDy = Math.max(fyPx, vh - fyPx);
  const rMax = Math.max(1e-4, Math.hypot(maxCornerDx, maxCornerDy) / halfDiag);
  const refMaxRatio =
    opts.direction === 'out' ? opticalRadialRatio(rMax, WARP_MAP_REF_FOV_RAD, 'out') : 1;

  const { mapWidth, mapHeight } = warpMapDimensions(vw, vh);
  const count = mapWidth * mapHeight;
  const dxArr = new Float32Array(count);
  const dyArr = new Float32Array(count);
  let peakRefPx = 0;

  let idx = 0;
  for (let iy = 0; iy < mapHeight; iy++) {
    const y = ((iy + 0.5) / mapHeight) * vh;
    const dv = y - fyPx;
    for (let ix = 0; ix < mapWidth; ix++) {
      const x = ((ix + 0.5) / mapWidth) * vw;
      const du = x - fxPx;
      const r = Math.hypot(du, dv) / halfDiag;

      let factor: number;
      switch (opts.direction) {
        case 'in': {
          const ratio = opticalRadialRatio(r, WARP_MAP_REF_FOV_RAD, 'in');
          factor = ratio - 1;
          break;
        }
        case 'out': {
          const ratio = opticalRadialRatio(r, WARP_MAP_REF_FOV_RAD, 'out');
          factor = ratio / refMaxRatio - 1;
          break;
        }
        default: {
          const unhandled: never = opts.direction;
          throw new Error(`Unknown transition direction: ${String(unhandled)}`);
        }
      }

      const dx = du * factor;
      const dy = dv * factor;
      dxArr[idx] = dx;
      dyArr[idx] = dy;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (absX > peakRefPx) peakRefPx = absX;
      if (absY > peakRefPx) peakRefPx = absY;
      idx++;
    }
  }

  const rgb = new Uint8Array(count * 3);
  const invPeak = peakRefPx > 1e-6 ? 127 / peakRefPx : 0;
  for (let i = 0; i < count; i++) {
    const p = i * 3;
    // Neutral zero displacement encodes symmetrically at byte 128 (±127 -> [1..255]) for zero center crease.
    rgb[p] = clamp(Math.round(128 + dxArr[i]! * invPeak), 1, 255);
    rgb[p + 1] = clamp(Math.round(128 + dyArr[i]! * invPeak), 1, 255);
    rgb[p + 2] = 128;
  }

  return { mapWidth, mapHeight, rMax, refMaxRatio, peakRefPx, rgb };
}

const mapCache = new Map<string, OpticalWarpMap>();

export function warpMapCacheKey(opts: {
  width: number;
  height: number;
  direction: TransitionDirection;
  focusX: number;
  focusY: number;
}): string {
  const vw = Math.max(1, Math.round(opts.width));
  const vh = Math.max(1, Math.round(opts.height));
  const fx = quantizeFocus(opts.focusX);
  const fy = quantizeFocus(opts.focusY);
  return `${vw}x${vh}:${opts.direction}:${fx.toFixed(3)},${fy.toFixed(3)}`;
}

/**
 * Returns a cached, synchronously baked PNG radial displacement map for `(width, height, direction, focusX, focusY)`.
 * Changing frame-to-frame warp intensity ONLY adjusts `<feDisplacementMap scale>` — zero `<feImage>` reloads!
 */
export function getOpticalWarpMap(opts: {
  width: number;
  height: number;
  direction: TransitionDirection;
  focusX: number;
  focusY: number;
}): OpticalWarpMap {
  const vw = Math.max(1, Math.round(opts.width));
  const vh = Math.max(1, Math.round(opts.height));
  const fx = quantizeFocus(opts.focusX);
  const fy = quantizeFocus(opts.focusY);
  const key = warpMapCacheKey({ width: vw, height: vh, direction: opts.direction, focusX: fx, focusY: fy });

  const cached = mapCache.get(key);
  if (cached) {
    // Refresh LRU order.
    mapCache.delete(key);
    mapCache.set(key, cached);
    return cached;
  }

  const field = computeOpticalWarpField({
    width: vw,
    height: vh,
    direction: opts.direction,
    focusX: fx,
    focusY: fy,
  });
  const pngBytes = encodeRgbPng(field.mapWidth, field.mapHeight, field.rgb);
  const dataUrl = `data:image/png;base64,${bytesToBase64(pngBytes)}`;

  const entry: OpticalWarpMap = {
    key,
    mapWidth: field.mapWidth,
    mapHeight: field.mapHeight,
    viewportWidth: vw,
    viewportHeight: vh,
    direction: opts.direction,
    focusX: fx,
    focusY: fy,
    rMax: field.rMax,
    peakRefPx: field.peakRefPx,
    refMaxRatio: field.refMaxRatio,
    dataUrl,
  };

  if (mapCache.size >= WARP_MAP_CACHE_LIMIT) {
    const oldest = mapCache.keys().next().value;
    if (oldest !== undefined) mapCache.delete(oldest);
  }
  mapCache.set(key, entry);
  return entry;
}

/**
 * Resolves exact per-frame CSS pre-scale + SVG `<feDisplacementMap>` filter parameters from a
 * continuous `BeatTransitionSample`. Returns `null` when settled or below sub-pixel threshold.
 */
export function resolveOpticalWarpFilter(opts: {
  sample: BeatTransitionSample;
  width: number;
  height: number;
  opaque: boolean;
}): OpticalWarpFilterSpec | null {
  const { sample, width, height, opaque } = opts;
  if (!sample.active || sample.warpStrength <= 1e-6 || sample.fovRad <= 1e-5 || width <= 0 || height <= 0) {
    return null;
  }

  const map = getOpticalWarpMap({
    width,
    height,
    direction: sample.direction,
    focusX: sample.focusX,
    focusY: sample.focusY,
  });

  let preScale: number;
  let amp: number;

  switch (sample.direction) {
    case 'in': {
      preScale = sample.scale;
      const refDrop = 1 - opticalRadialRatio(map.rMax, WARP_MAP_REF_FOV_RAD, 'in');
      const curDrop = 1 - opticalRadialRatio(map.rMax, sample.fovRad, 'in');
      amp = refDrop > 1e-6 ? curDrop / refDrop : 0;
      break;
    }
    case 'out': {
      const mCur = opticalRadialRatio(map.rMax, sample.fovRad, 'out');
      preScale = sample.scale / mCur;
      const refDrop = 1 - 1 / map.refMaxRatio;
      const curDrop = 1 - 1 / mCur;
      amp = refDrop > 1e-6 ? curDrop / refDrop : 0;
      break;
    }
    default: {
      const unhandled: never = sample.direction;
      throw new Error(`Unknown transition direction: ${String(unhandled)}`);
    }
  }

  const maxDispPx = map.peakRefPx * amp;
  const feScale = maxDispPx * (255 / 127);
  if (feScale < MIN_VISIBLE_FE_SCALE_PX) {
    return null;
  }

  const neutralOffsetPx = feScale / 510;
  const halfDiag = 0.5 * Math.hypot(width, height);
  const caPx = sample.chromaticAbPx * (halfDiag / REFERENCE_HALF_DIAG_PX);
  // Single-map RGB scale split yields zero center CA & corner-peaking dispersion on 'in' (strictly monotonic map);
  // keep 'out' single-channel so mid-field subjects stay 100% free of color fringing.
  const useChromaticAb = opaque && sample.direction === 'in' && caPx >= MIN_VISIBLE_CA_PX && feScale >= 4;
  const caDelta = caPx * (255 / 127);

  return {
    map,
    preScale,
    feScale,
    neutralOffsetPx,
    useChromaticAb,
    feScaleR: feScale + caDelta,
    feScaleB: Math.max(0, feScale - caDelta),
  };
}

/** Clears the in-memory displacement map cache (useful for deterministic unit tests). */
export function clearWarpMapCache(): void {
  mapCache.clear();
}
