// Prints a Lottie's metadata and its final-frame content box (canvas px), optionally next to an SVG's ink bounds.
// Usage: npx tsx scripts/lottie-probe.ts <file.json> [--svg assets/brand/muse-wordmark.svg] [--frames 0,10,20]
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { alphaBounds } from '../src/engine/lottie';
import { probeLottieFile } from '../server/media/lottie';
import { measureLottieContentBox } from '../server/media/lottieMeasure';
import { launchBrowser } from '../server/render/browser';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { svg: { type: 'string' }, frames: { type: 'string' } },
});
const file = positionals[0];
if (!file) {
  console.error('Usage: npx tsx scripts/lottie-probe.ts <file.json> [--svg file.svg] [--frames 0,10,20]');
  process.exit(1);
}

const probed = await probeLottieFile(path.resolve(file));
if (!probed) throw new Error(`${file} is not a Lottie (Bodymovin) JSON`);
const { meta, doc } = probed;
const d = doc as Record<string, unknown>;
console.log(JSON.stringify({ file, ...meta, ip: d.ip, op: d.op, version: d.v, layers: (d.layers as unknown[]).length, assets: (d.assets as unknown[] | undefined)?.length ?? 0 }));

const finalBox = await measureLottieContentBox(doc);
console.log(JSON.stringify({ finalFrameContentBox: finalBox }));

if (values.frames) {
  for (const f of values.frames.split(',').map(Number)) {
    console.log(JSON.stringify({ frame: f, contentBox: await measureLottieContentBox(doc, { frame: f }) }));
  }
}

if (values.svg) {
  const svgText = await fs.readFile(path.resolve(values.svg), 'utf8');
  const m = /viewBox="([\d.\s-]+)"/.exec(svgText);
  const [, , vw, vh] = (m?.[1] ?? '0 0 100 100').trim().split(/\s+/).map(Number) as [number, number, number, number];
  const scale = 2400 / Math.max(vw, vh);
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: Math.ceil(vw), height: Math.ceil(vh) }, deviceScaleFactor: scale });
    const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgText).toString('base64')}`;
    await page.setContent(`<html><body style="margin:0;background:transparent"><img id="i" src="${dataUrl}" style="display:block;width:${vw}px;height:${vh}px"></body></html>`);
    await page.locator('#i').evaluate((img: HTMLImageElement) => img.decode());
    const shot = await page.locator('#i').screenshot({ omitBackground: true, type: 'png' });
    const png = PNG.sync.read(shot);
    const b = alphaBounds(png.data, png.width, png.height)!;
    const ink = { x: b.x / scale, y: b.y / scale, width: b.width / scale, height: b.height / scale };
    console.log(JSON.stringify({ svg: values.svg, viewBox: { width: vw, height: vh }, ink, inkNormalized: { left: ink.x / vw, top: ink.y / vh, right: (ink.x + ink.width) / vw, bottom: (ink.y + ink.height) / vh } }));
  } finally {
    await browser.close();
  }
}
