import { PNG } from 'pngjs';

/** A straight-alpha (unpremultiplied) sRGB RGBA image, 8 bits per channel, as Chromium screenshots and PNGs store it. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** sRGB (IEC 61966-2-1) decode, 0..1 → linear light 0..1. */
export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** sRGB encode, linear light 0..1 → 0..1. */
export function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

const SRGB_TO_LINEAR = new Float32Array(256);
for (let c = 0; c < 256; c++) SRGB_TO_LINEAR[c] = srgbToLinear(c / 255);

// Linear values are quantized to 16 bits for the inverse table. Every 8-bit level lands at least ~20 steps from its
// neighbours' rounding boundaries, so an unchanged pixel always encodes back to its original byte.
const INVERSE_STEPS = 65535;
const LINEAR_TO_SRGB = new Uint8Array(INVERSE_STEPS + 1);
for (let i = 0; i <= INVERSE_STEPS; i++) LINEAR_TO_SRGB[i] = Math.round(255 * linearToSrgb(i / INVERSE_STEPS));

function encode8(linear: number): number {
  const i = Math.round(linear * INVERSE_STEPS);
  return LINEAR_TO_SRGB[i < 0 ? 0 : i > INVERSE_STEPS ? INVERSE_STEPS : i]!;
}

/**
 * Averages frames the way a camera shutter integrates light: in linear light, premultiplied by alpha.
 * Color = Σ(rgb_linear·α·w) / Σ(α·w) and alpha = Σ(α·w) / Σw, so a transparent overlay's edges blur into
 * partial alpha with their true color (no dark fringe), and opaque pixels mix as light, not as sRGB numbers.
 */
export class ShutterAccumulator {
  readonly width: number;
  readonly height: number;
  /** Premultiplied linear r, g, b and α per pixel, each already multiplied by the sample weight. */
  private readonly sums: Float32Array;
  private totalWeight = 0;

  // Plain fields, not parameter properties: blend workers may load this file with Node's type stripping.
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.sums = new Float32Array(width * height * 4);
  }

  add(image: RgbaImage, weight = 1): void {
    if (image.width !== this.width || image.height !== this.height) {
      throw new Error(`Shutter sample is ${image.width}x${image.height}, expected ${this.width}x${this.height}`);
    }
    if (!(weight > 0)) return;
    const { data } = image;
    const sums = this.sums;
    const n = sums.length;
    const alphaScale = weight / 255;
    for (let i = 0; i < n; i += 4) {
      const a = data[i + 3]!;
      if (a === 0) continue;
      const aw = a * alphaScale;
      sums[i] = sums[i]! + SRGB_TO_LINEAR[data[i]!]! * aw;
      sums[i + 1] = sums[i + 1]! + SRGB_TO_LINEAR[data[i + 1]!]! * aw;
      sums[i + 2] = sums[i + 2]! + SRGB_TO_LINEAR[data[i + 2]!]! * aw;
      sums[i + 3] = sums[i + 3]! + aw;
    }
    this.totalWeight += weight;
  }

  /** The averaged frame as straight-alpha sRGB RGBA. */
  resolve(): RgbaImage {
    if (this.totalWeight <= 0) throw new Error('No shutter samples to resolve');
    const sums = this.sums;
    const n = sums.length;
    const out = new Uint8Array(n);
    const inverseWeight = 1 / this.totalWeight;
    for (let i = 0; i < n; i += 4) {
      const a = sums[i + 3]!;
      if (a <= 0) continue;
      const alpha = Math.round(a * inverseWeight * 255);
      if (alpha === 0) continue;
      const inverseAlpha = 1 / a;
      out[i] = encode8(sums[i]! * inverseAlpha);
      out[i + 1] = encode8(sums[i + 1]! * inverseAlpha);
      out[i + 2] = encode8(sums[i + 2]! * inverseAlpha);
      out[i + 3] = alpha > 255 ? 255 : alpha;
    }
    return { width: this.width, height: this.height, data: out };
  }
}

/** Shutter average of `images` (equal weights unless given); see ShutterAccumulator. */
export function blendFrames(images: readonly RgbaImage[], weights?: readonly number[]): RgbaImage {
  const first = images[0];
  if (!first) throw new Error('blendFrames needs at least one image');
  const acc = new ShutterAccumulator(first.width, first.height);
  images.forEach((image, i) => acc.add(image, weights?.[i] ?? 1));
  return acc.resolve();
}

export function decodePng(buf: Buffer): RgbaImage {
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: png.data };
}

/**
 * PNG for a blended frame. Opaque frames (combined) are written as RGB. Filter 1 (Sub) plus a fast deflate keeps
 * encoding cheap; overlays are mostly transparent, so they still compress well.
 */
export function encodePng(image: RgbaImage, opts: { opaque?: boolean } = {}): Buffer {
  const png = new PNG({ width: image.width, height: image.height, colorType: opts.opaque ? 2 : 6, inputColorType: 6, inputHasAlpha: true });
  png.data = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  return PNG.sync.write(png, { colorType: opts.opaque ? 2 : 6, inputColorType: 6, inputHasAlpha: true, deflateLevel: 3, filterType: 1 });
}

/** Decodes PNG samples, blends them in linear light, and encodes the result as PNG. */
export function blendPngs(pngs: readonly Buffer[], opts: { weights?: readonly number[]; opaque?: boolean } = {}): Buffer {
  const first = pngs[0];
  if (!first) throw new Error('blendPngs needs at least one PNG');
  let acc: ShutterAccumulator | undefined;
  pngs.forEach((buf, i) => {
    const image = decodePng(buf);
    acc ??= new ShutterAccumulator(image.width, image.height);
    acc.add(image, opts.weights?.[i] ?? 1);
  });
  return encodePng(acc!.resolve(), { opaque: opts.opaque });
}
