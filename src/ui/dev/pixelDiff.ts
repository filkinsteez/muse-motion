import { PNG } from 'pngjs';

export interface PixelDiff {
  width: number;
  height: number;
  /** Pixels where any RGBA channel differs. */
  changed: number;
  /** Largest per-channel difference, 0-255. */
  maxDelta: number;
  /** Bounding box of the changed pixels. */
  bounds: { x: number; y: number; width: number; height: number } | null;
}

/**
 * Exact RGBA comparison of two same-size PNGs. When pixels differ, also returns a heatmap: image `a` dimmed to
 * 25% grey with changed pixels in magenta (brighter = larger difference).
 */
export function diffPng(a: Buffer, b: Buffer): { diff: PixelDiff; heatmap?: Buffer } {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) {
    throw new Error(`Image sizes differ: ${pa.width}x${pa.height} vs ${pb.width}x${pb.height}`);
  }
  const { width, height } = pa;
  const deltas = new Uint8Array(width * height);
  let changed = 0;
  let maxDelta = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const d = Math.max(
      Math.abs(pa.data[i]! - pb.data[i]!),
      Math.abs(pa.data[i + 1]! - pb.data[i + 1]!),
      Math.abs(pa.data[i + 2]! - pb.data[i + 2]!),
      Math.abs(pa.data[i + 3]! - pb.data[i + 3]!),
    );
    if (d === 0) continue;
    deltas[p] = d;
    changed++;
    maxDelta = Math.max(maxDelta, d);
    const x = p % width;
    const y = (p - x) / width;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const bounds = changed ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
  const diff = { width, height, changed, maxDelta, bounds };
  if (!changed) return { diff };

  const out = new PNG({ width, height });
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const d = deltas[p]!;
    if (d) {
      const v = 128 + Math.round((127 * d) / 255);
      out.data[i] = v;
      out.data[i + 1] = 0;
      out.data[i + 2] = v;
    } else {
      const alpha = pa.data[i + 3]! / 255;
      const grey = Math.round(((pa.data[i]! + pa.data[i + 1]! + pa.data[i + 2]!) / 3) * alpha * 0.25);
      out.data[i] = grey;
      out.data[i + 1] = grey;
      out.data[i + 2] = grey;
    }
    out.data[i + 3] = 255;
  }
  return { diff, heatmap: PNG.sync.write(out) };
}
