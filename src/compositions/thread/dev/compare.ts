/// <reference types="node" />
// Side-by-side + diff of two PNGs composited over white.
// npx tsx src/compositions/thread/dev/compare.ts <reference.png> <capture.png> <out.png> [scale=2]
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

type RGB = [number, number, number];

function sample(png: PNG, x: number, y: number): RGB {
  if (x >= png.width || y >= png.height) return [255, 255, 255];
  const i = (y * png.width + x) * 4;
  const a = png.data[i + 3] / 255;
  return [0, 1, 2].map((c) => Math.round(png.data[i + c] * a + 255 * (1 - a))) as RGB;
}

function main(): void {
  const [refPath, capPath, outPath, scaleArg] = process.argv.slice(2);
  if (!refPath || !capPath || !outPath) throw new Error('usage: compare.ts <reference.png> <capture.png> <out.png> [scale]');
  const scale = Number(scaleArg ?? 2);
  const ref = PNG.sync.read(readFileSync(refPath));
  const cap = PNG.sync.read(readFileSync(capPath));
  const width = Math.max(ref.width, cap.width);
  const height = Math.max(ref.height, cap.height);
  const gutter = 8;
  const out = new PNG({ width: width * 3 + gutter * 2, height });
  out.data.fill(255);

  const band = 10 * scale;
  const bands = new Array<number>(Math.ceil(height / band)).fill(0);
  let total = 0;
  let over = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = sample(ref, x, y);
      const b = sample(cap, x, y);
      const d = (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      total += d;
      if (d > 40) over++;
      bands[Math.floor(y / band)] += d;
      const heat = Math.min(255, d * 4);
      const gray = Math.round(255 - (255 - (a[0] + a[1] + a[2]) / 3) * 0.25);
      const panels: RGB[] = [a, b, [Math.max(gray, heat), Math.round(gray * (1 - heat / 255)), Math.round(gray * (1 - heat / 255))]];
      panels.forEach((rgb, p) => {
        const o = (y * out.width + p * (width + gutter) + x) * 4;
        out.data[o] = rgb[0];
        out.data[o + 1] = rgb[1];
        out.data[o + 2] = rgb[2];
        out.data[o + 3] = 255;
      });
    }
  }
  writeFileSync(outPath, PNG.sync.write(out));

  const pixels = width * height;
  console.log(`reference ${ref.width}x${ref.height}, capture ${cap.width}x${cap.height}`);
  console.log(`mean abs diff ${(total / pixels).toFixed(2)} / 255; pixels over 40: ${((over / pixels) * 100).toFixed(2)}%`);
  const worst = bands
    .map((sum, i) => ({ y0: (i * band) / scale, y1: ((i + 1) * band) / scale, mean: sum / (band * width) }))
    .sort((p, q) => q.mean - p.mean)
    .slice(0, 12);
  console.log('worst 10px bands (logical y):');
  for (const w of worst) console.log(`  y ${w.y0}-${w.y1}: ${w.mean.toFixed(2)}`);
  console.log(outPath);
}

main();
