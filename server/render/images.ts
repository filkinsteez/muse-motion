import { PNG } from 'pngjs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width/height from a PNG or JPEG header, without decoding the image. */
export function imageSize(buf: Buffer): { width: number; height: number; type: 'png' | 'jpeg' } | undefined {
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: 'png' };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return undefined;
      const marker = buf[i + 1]!;
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isStartOfFrame) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), type: 'jpeg' };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return undefined;
}

export interface AlphaStats {
  width: number;
  height: number;
  /** Alpha of the four corner pixels: top-left, top-right, bottom-left, bottom-right. */
  corners: [number, number, number, number];
  /** Pixels with alpha > 0. */
  nonTransparent: number;
  /** Pixels with alpha === 255. */
  opaque: number;
}

export function pngAlphaStats(buf: Buffer): AlphaStats {
  const png = PNG.sync.read(buf);
  const { width, height, data } = png;
  const alphaAt = (x: number, y: number) => data[(y * width + x) * 4 + 3]!;
  let nonTransparent = 0;
  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]!;
    if (a > 0) nonTransparent++;
    if (a === 255) opaque++;
  }
  return {
    width,
    height,
    corners: [alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(0, height - 1), alphaAt(width - 1, height - 1)],
    nonTransparent,
    opaque,
  };
}
