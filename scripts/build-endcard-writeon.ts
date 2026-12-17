// Builds the Muse end-card write-on from the reference animation (Docs/muse_endcard.mp4) for the crisp Figma wordmark
// (assets/brand/endcard/muse-wordmark-union.svg): one cover per project frame, painted black over the strokes the
// reference hasn't written yet (in final-word coordinates), plus the per-frame horizontal slide that keeps the word
// centered as it writes. Output: assets/brand/endcard/muse-wordmark-writeon-cover.png + muse-wordmark-writeon.json.
// Usage: npx tsx scripts/build-endcard-writeon.ts [--speed 1.2] [--fps 24]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { FFMPEG } from '../server/media/ffmpeg';
import { launchBrowser } from '../server/render/browser';
import { REPO_ROOT } from '../server/render/paths';

const REF_VIDEO = 'Docs/muse_endcard.mp4';
const OUT_DIR = 'assets/brand/endcard';
const WORDMARK_SVG = `${OUT_DIR}/muse-wordmark-union.svg`;
/** Figma 8279:3511 places the 584.943 × 208 wordmark at (667.528, 436) in its 1920 × 1080 frame. */
const FIGMA_BOX = { x: 667.528, y: 436, width: 584.943, height: 208 };
const COVER_SCALE = 2;
/** Only rows above the footer carry wordmark pixels. */
const WORD_ROWS = 900;
/** Reveal edges grow by this many reference px so the vector's own anti-aliased outline is never covered. */
const DILATE_PX = 3;

interface Gray {
  width: number;
  height: number;
  data: Float32Array;
}

/** Soft coverage (0..1) of the saturated blue wordmark against black. */
function blueCoverage(png: PNG): Gray {
  const data = new Float32Array(png.width * WORD_ROWS);
  for (let y = 0; y < WORD_ROWS; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const v = (png.data[i + 2]! - png.data[i]! - 20) / 180;
      data[y * png.width + x] = v <= 0 ? 0 : v >= 1 ? 1 : v;
    }
  }
  return { width: png.width, height: WORD_ROWS, data };
}

/** Binary reveal matte: half-covered reference pixels count as written, faint codec noise doesn't. */
function harden(g: Gray): Gray {
  return { width: g.width, height: g.height, data: g.data.map((v) => (v >= 0.5 ? 1 : 0)) };
}

/** Separable box blur; thresholding the result rounds off codec jaggies along the stroke tips. */
function boxBlur(g: Gray, r: number): Gray {
  const n = 2 * r + 1;
  const tmp = new Float32Array(g.data.length);
  const out = new Float32Array(g.data.length);
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) {
        const xx = Math.min(g.width - 1, Math.max(0, x + d));
        sum += g.data[y * g.width + xx]!;
      }
      tmp[y * g.width + x] = sum / n;
    }
  }
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) {
        const yy = Math.min(g.height - 1, Math.max(0, y + d));
        sum += tmp[yy * g.width + x]!;
      }
      out[y * g.width + x] = sum / n;
    }
  }
  return { width: g.width, height: g.height, data: out };
}

function count(g: Gray, threshold = 0.5): number {
  let n = 0;
  for (const v of g.data) if (v >= threshold) n++;
  return n;
}

function bbox(g: Gray, threshold = 0.5): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = g.width;
  let maxX = -1;
  let minY = g.height;
  let maxY = -1;
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      if (g.data[y * g.width + x]! < threshold) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, maxX, minY, maxY };
}

function maxFilter(g: Gray, r: number): Gray {
  const tmp = new Float32Array(g.data.length);
  const out = new Float32Array(g.data.length);
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      let m = 0;
      for (let d = -r; d <= r; d++) {
        const xx = x + d;
        if (xx >= 0 && xx < g.width) m = Math.max(m, g.data[y * g.width + xx]!);
      }
      tmp[y * g.width + x] = m;
    }
  }
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      let m = 0;
      for (let d = -r; d <= r; d++) {
        const yy = y + d;
        if (yy >= 0 && yy < g.height) m = Math.max(m, tmp[yy * g.width + x]!);
      }
      out[y * g.width + x] = m;
    }
  }
  return { width: g.width, height: g.height, data: out };
}

/** The integer dx that best fits `frame`'s revealed pixels inside the (dilated) final word shifted right by dx. */
function slideOf(frame: Gray, final: Gray): number {
  const pts: number[] = [];
  for (let i = 0; i < frame.data.length; i++) if (frame.data[i]! >= 0.5) pts.push(i);
  let best = { dx: 0, score: -1 };
  for (let dx = -10; dx <= 160; dx++) {
    let inside = 0;
    for (const i of pts) {
      const x = (i % frame.width) - dx;
      if (x >= 0 && x < frame.width && final.data[i - dx]! >= 0.5) inside++;
    }
    const score = inside / Math.max(1, pts.length);
    if (score > best.score + 1e-9) best = { dx, score };
  }
  return best.dx;
}

function sample(g: Gray, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= g.width || yy >= g.height ? 0 : g.data[yy * g.width + xx]!);
  return (
    at(x0, y0) * (1 - fx) * (1 - fy) + at(x0 + 1, y0) * fx * (1 - fy) + at(x0, y0 + 1) * (1 - fx) * fy + at(x0 + 1, y0 + 1) * fx * fy
  );
}

async function rasterizeFigmaWordmark(): Promise<Gray> {
  const svg = await fs.readFile(path.join(REPO_ROOT, WORDMARK_SVG), 'utf8');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    await page.setContent(
      `<html><body style="margin:0;background:#000"><img id="w" src="${src}" style="position:absolute;left:${FIGMA_BOX.x}px;top:${FIGMA_BOX.y}px;width:${FIGMA_BOX.width}px;height:${FIGMA_BOX.height}px"></body></html>`,
    );
    await page.locator('#w').evaluate((img: HTMLImageElement) => img.decode());
    return blueCoverage(PNG.sync.read(await page.screenshot({ type: 'png' })));
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { speed: { type: 'string' }, fps: { type: 'string' } } });
  const speed = Number(values.speed ?? 1.2);
  const compFps = Number(values.fps ?? 24);

  const refDir = path.join(REPO_ROOT, 'cache/endcard-writeon/ref');
  await fs.mkdir(refDir, { recursive: true });
  const probe = spawnSync(FFMPEG, ['-hide_banner', '-i', path.join(REPO_ROOT, REF_VIDEO)], { encoding: 'utf8' });
  const fpsMatch = /, ([\d.]+) fps,/.exec(probe.stderr);
  if (!fpsMatch) throw new Error(`Could not read the frame rate of ${REF_VIDEO}`);
  const refFps = Number(fpsMatch[1]);
  const extract = spawnSync(FFMPEG, ['-v', 'error', '-y', '-i', path.join(REPO_ROOT, REF_VIDEO), '-vsync', '0', path.join(refDir, 'f_%03d.png')]);
  if (extract.status !== 0) throw new Error(`ffmpeg failed: ${extract.stderr}`);
  const files = (await fs.readdir(refDir)).filter((f) => f.endsWith('.png')).sort();
  const ref = await Promise.all(files.map(async (f) => blueCoverage(PNG.sync.read(await fs.readFile(path.join(refDir, f))))));

  const final = ref[ref.length - 1]!;
  const finalCount = count(final);
  const complete = ref.findIndex((g) => count(g) >= finalCount * 0.995);
  const finalDilated = maxFilter(final, 1);
  const slides = ref.slice(0, complete + 1).map((g) => slideOf(g, finalDilated));
  slides[complete] = 0;

  // Reference → Figma frame mapping from the two finished words' bounds.
  const rb = bbox(final);
  const fb = bbox(await rasterizeFigmaWordmark());
  const s = ((fb.maxX - fb.minX + 1) / (rb.maxX - rb.minX + 1) + (fb.maxY - fb.minY + 1) / (rb.maxY - rb.minY + 1)) / 2;
  const refC = { x: (rb.minX + rb.maxX) / 2, y: (rb.minY + rb.maxY) / 2 };
  const figC = { x: (fb.minX + fb.maxX) / 2, y: (fb.minY + fb.maxY) / 2 };

  // Reference frame index (0-based, fractional) shown on project frame n.
  const refIndexAt = (n: number) => (n * speed * refFps) / compFps;
  const frames = Math.ceil((complete * compFps) / (speed * refFps) - 1e-6);
  const shifted = ref.slice(0, complete).map((g, j) => {
    const dx = slides[j]!;
    const data = new Float32Array(g.data.length);
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const xx = x + dx;
        data[y * g.width + x] = xx >= 0 && xx < g.width ? g.data[y * g.width + xx]! : 0;
      }
    }
    return maxFilter(harden(boxBlur(harden({ width: g.width, height: g.height, data }), 2)), DILATE_PX);
  });

  const cw = Math.round(FIGMA_BOX.width * COVER_SCALE);
  const ch = Math.round(FIGMA_BOX.height * COVER_SCALE);
  const sprite = new PNG({ width: cw, height: ch * frames });
  const slide: number[] = [];
  for (let n = 0; n < frames; n++) {
    // Nearest reference frame: blending two mattes would leave the newest stroke segment half covered.
    // The slide moves word and cover together, so it can stay sub-frame smooth.
    const k = refIndexAt(n);
    const j = Math.min(complete - 1, Math.round(k));
    const k0 = Math.min(complete, Math.floor(k));
    const dx = slides[k0]! + (slides[Math.min(complete, k0 + 1)]! - slides[k0]!) * (k - k0);
    slide.push(Math.round(((dx * s) / FIGMA_BOX.width) * 1e5) / 1e5);
    for (let v = 0; v < ch; v++) {
      for (let u = 0; u < cw; u++) {
        const fx = FIGMA_BOX.x + ((u + 0.5) * FIGMA_BOX.width) / cw;
        const fy = FIGMA_BOX.y + ((v + 0.5) * FIGMA_BOX.height) / ch;
        const rx = refC.x + (fx - figC.x) / s - 0.5;
        const ry = refC.y + (fy - figC.y) / s - 0.5;
        const a = sample(shifted[j]!, rx, ry);
        const o = ((n * ch + v) * cw + u) * 4;
        sprite.data[o] = 0;
        sprite.data[o + 1] = 0;
        sprite.data[o + 2] = 0;
        sprite.data[o + 3] = Math.round(255 * (1 - Math.min(1, a)));
      }
    }
  }

  await fs.writeFile(path.join(REPO_ROOT, OUT_DIR, 'muse-wordmark-writeon-cover.png'), PNG.sync.write(sprite));
  const meta = {
    source: REF_VIDEO,
    refFps,
    refCompleteFrame: complete,
    refSlidesPx: slides,
    speed,
    fps: compFps,
    frames,
    coverSize: { width: cw, height: ch },
    refToFigmaScale: Math.round(s * 1e4) / 1e4,
    slide,
  };
  await fs.writeFile(path.join(REPO_ROOT, OUT_DIR, 'muse-wordmark-writeon.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(JSON.stringify({ ...meta, refBox: rb, figmaBox: fb }));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
