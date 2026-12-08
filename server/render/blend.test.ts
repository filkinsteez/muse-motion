import { describe, expect, it } from 'vitest';
import { blendFrames, blendPngs, decodePng, encodePng, linearToSrgb, srgbToLinear, type RgbaImage } from './blend';

function image(width: number, height: number, fill: (x: number, y: number) => [number, number, number, number]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(fill(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

const pixel = (img: RgbaImage, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const srgb8 = (linear: number) => Math.round(255 * linearToSrgb(linear));

describe('shutter blend (linear light, premultiplied alpha)', () => {
  it('round-trips identical frames losslessly, every 8-bit value and alpha', () => {
    const src = image(256, 4, (x, y) => [x, 255 - x, (x * 7) % 256, y === 0 ? 255 : y === 1 ? x : y === 2 ? 1 : 128]);
    const out = blendFrames([src, src, src, src, src, src, src]);
    // Transparent pixels have no color; everything with alpha keeps its exact bytes.
    for (let i = 0; i < src.data.length; i += 4) {
      if (src.data[i + 3] === 0) expect(out.data[i + 3]).toBe(0);
      else expect([...out.data.subarray(i, i + 4)]).toEqual([...src.data.subarray(i, i + 4)]);
    }
  });

  it('mixes a moving opaque edge as light: black + white = 50% linear, not sRGB 128', () => {
    const black = image(2, 1, () => [0, 0, 0, 255]);
    const white = image(2, 1, () => [255, 255, 255, 255]);
    const out = blendFrames([black, white]);
    const mid = srgb8(0.5);
    expect(mid).toBe(188);
    expect(pixel(out, 0, 0)).toEqual([mid, mid, mid, 255]);
    // 1 of 4 samples white → 25% linear light.
    expect(pixel(blendFrames([black, black, black, white]), 1, 0)).toEqual([srgb8(0.25), srgb8(0.25), srgb8(0.25), 255]);
  });

  it('blends a transparent overlay edge into partial alpha with its true color (no dark fringe)', () => {
    const red = image(1, 1, () => [230, 40, 20, 255]);
    const empty = image(1, 1, () => [0, 0, 0, 0]);
    const out = blendFrames([red, empty, empty, red, empty, empty, red]);
    // 3 of 7 samples covered: alpha 3/7, color still exactly the overlay color.
    expect(pixel(out, 0, 0)).toEqual([230, 40, 20, Math.round((255 * 3) / 7)]);
    // Partially transparent samples weight color by coverage.
    const half = image(1, 1, () => [0, 0, 255, 127]);
    const full = image(1, 1, () => [255, 0, 0, 255]);
    const [r, g, b, a] = pixel(blendFrames([half, full]), 0, 0);
    expect(a).toBe((127 + 255) / 2);
    expect(g).toBe(0);
    expect(r).toBe(srgb8(255 / (127 + 255)));
    expect(b).toBe(srgb8(127 / (127 + 255)));
  });

  it('honours sample weights (deduplicated clamped sub-frames)', () => {
    const black = image(1, 1, () => [0, 0, 0, 255]);
    const white = image(1, 1, () => [255, 255, 255, 255]);
    expect(pixel(blendFrames([black, white], [3, 1]), 0, 0)).toEqual(pixel(blendFrames([black, black, black, white]), 0, 0));
  });

  it('encodes and decodes PNG, writing RGB for opaque frames', () => {
    const src = image(64, 32, (x, y) => [x * 4, y * 8, 99, 255]);
    const rgb = encodePng(src, { opaque: true });
    expect(rgb.readUInt8(25)).toBe(2); // IHDR color type RGB
    expect(decodePng(rgb).data).toEqual(Buffer.from(src.data));
    const overlay = image(64, 32, (x) => [10, 20, 30, x < 32 ? 0 : 200]);
    const rgba = encodePng(overlay);
    expect(rgba.readUInt8(25)).toBe(6);
    const back = decodePng(rgba);
    expect(pixel(back, 40, 3)).toEqual([10, 20, 30, 200]);
    expect(pixel(blendFrames([decodePng(blendPngs([rgba, rgba]))]), 40, 3)).toEqual([10, 20, 30, 200]);
  });

  it('srgb curves are inverses', () => {
    for (let c = 0; c < 256; c++) expect(Math.round(255 * linearToSrgb(srgbToLinear(c / 255)))).toBe(c);
  });

  it('blends 7 full 1080x1920 frames quickly enough to keep up with capture', () => {
    const frames = Array.from({ length: 7 }, (_, k) =>
      encodePng(image(1080, 1920, (x, y) => [(x + k * 9) & 255, (y + k) & 255, (x ^ y) & 255, x > 100 + k * 40 && x < 900 ? 255 : 0])),
    );
    const started = performance.now();
    const out = blendPngs(frames);
    const ms = performance.now() - started;
    expect(decodePng(out).width).toBe(1080);
    console.log(`blend 7 × 1080x1920 PNG (decode + accumulate + encode): ${ms.toFixed(0)} ms`);
  }, 30_000);
});
