// Builds a synthetic device kit (frame with a transparent display, soft shadow, faint glass) from the
// placeholder geometry, an ffmpeg test-pattern screen recording, and projects/dev/phone-asset.muse.json,
// to exercise the asset-device, image-screen, and video-screen paths end to end. Everything lands in the
// gitignored projects/dev/ and is flagged placeholder, so it can't pass for an approved asset.
//   npx tsx src/compositions/device/dev/makeTestKit.ts
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { runFfmpeg } from '../../../../server/media/ffmpeg';
import { PLACEHOLDER_DEVICE_ASPECT } from '../../../engine/defaults';
import { parseProject, type Asset, type PhoneBeat, type Rect } from '../../../engine/schema';
import { placeholderDeviceLayout, type RoundedRect } from '../geometry';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const OUT = 'projects/dev/phone-assets';
const BODY_HEIGHT = 2000;
const PAD = Math.round(BODY_HEIGHT * 0.06);
const VIDEO = { width: 786, height: 1704, seconds: 6 };

function rect(r: Rect, radius = 0, attrs = ''): string {
  return `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${radius}" ry="${radius}" ${attrs}/>`;
}

function rounded(r: RoundedRect, attrs: string): string {
  return rect(r, r.radius, attrs);
}

function kitSvgs() {
  const layout = placeholderDeviceLayout({ x: PAD, y: PAD, width: BODY_HEIGHT * PLACEHOLDER_DEVICE_ASPECT, height: BODY_HEIGHT });
  const { body, glass, screen, island, buttons, scale } = layout;
  const width = Math.ceil(body.x + body.width + PAD);
  const height = Math.ceil(body.y + body.height + PAD);
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  const hairline = Math.max(1, 0.6 * scale);

  const frame = `${open}
<defs>
  <linearGradient id="ti" x1="0" y1="0" x2="0.35" y2="1">
    <stop offset="0" stop-color="#707175"/><stop offset="0.18" stop-color="#47484c"/><stop offset="0.46" stop-color="#393a3d"/>
    <stop offset="0.72" stop-color="#404145"/><stop offset="1" stop-color="#5e5f63"/>
  </linearGradient>
  <linearGradient id="btnL" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#2a2b2e"/><stop offset="0.55" stop-color="#56575b"/><stop offset="1" stop-color="#3d3e41"/></linearGradient>
  <linearGradient id="btnR" x1="1" x2="0" y1="0" y2="0"><stop offset="0" stop-color="#2a2b2e"/><stop offset="0.55" stop-color="#56575b"/><stop offset="1" stop-color="#3d3e41"/></linearGradient>
  <mask id="display"><rect width="${width}" height="${height}" fill="white"/>${rounded(screen, 'fill="black"')}</mask>
</defs>
${buttons.map((b) => rect(b, b.width / 2, `fill="url(#${b.side === 'left' ? 'btnL' : 'btnR'})"`)).join('\n')}
<g mask="url(#display)">
  ${rounded(body, 'fill="url(#ti)"')}
  ${rounded({ ...body, x: body.x + hairline / 2, y: body.y + hairline / 2, width: body.width - hairline, height: body.height - hairline, radius: body.radius - hairline / 2 }, `fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="${hairline}"`)}
  ${rounded(glass, `fill="#050506" stroke="rgba(0,0,0,0.6)" stroke-width="${hairline}"`)}
</g>
${rounded(island, 'fill="#000"')}
</svg>`;

  const shadow = `${open}
<defs><filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${0.025 * body.height}"/></filter></defs>
${rounded({ ...body, y: body.y + 0.02 * body.height }, 'fill="rgba(0,0,0,0.2)" filter="url(#soft)"')}
</svg>`;

  const glassSvg = `${open}
<defs>
  <clipPath id="scr">${rounded(screen, '')}</clipPath>
  <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgba(255,255,255,0.10)"/><stop offset="0.5" stop-color="rgba(255,255,255,0)"/></linearGradient>
</defs>
<g clip-path="url(#scr)"><rect x="${screen.x}" y="${screen.y}" width="${screen.width}" height="${screen.height}" fill="url(#sheen)"/></g>
</svg>`;

  const spec = { x: screen.x, y: screen.y, width: screen.width, height: screen.height, radius: screen.radius };
  return { width, height, spec, svgs: { 'frame.png': frame, 'shadow.png': shadow, 'glass.png': glassSvg } };
}

async function rasterize(svgs: Record<string, string>, width: number, height: number): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    for (const [name, svg] of Object.entries(svgs)) {
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
      await page.screenshot({ path: path.join(repoRoot, OUT, name), omitBackground: true, clip: { x: 0, y: 0, width, height } });
    }
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  await mkdir(path.join(repoRoot, OUT), { recursive: true });
  const kit = kitSvgs();
  await rasterize(kit.svgs, kit.width, kit.height);

  const videoPath = `${OUT}/screen-test-pattern.mp4`;
  await runFfmpeg([
    '-y', '-f', 'lavfi', '-i', `testsrc=size=${VIDEO.width}x${VIDEO.height}:rate=24:duration=${VIDEO.seconds}`,
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '18', path.join(repoRoot, videoPath),
  ]);

  const generated = { type: 'generated' as const, importedAt: new Date().toISOString() };
  const assets: Asset[] = [
    {
      id: 'device-test-kit',
      kind: 'device',
      path: `${OUT}/frame.png`,
      width: kit.width,
      height: kit.height,
      device: { screen: kit.spec, glassPath: `${OUT}/glass.png`, shadowPath: `${OUT}/shadow.png` },
      placeholder: true,
      label: 'test kit, not a photographed device',
      source: generated,
    },
    {
      id: 'screen-figma-reference',
      kind: 'image',
      path: 'assets/figma/reference/conversation-history@2x.png',
      width: 794,
      height: 1712,
      placeholder: true,
      label: 'Figma reference render, not an approved capture',
      source: { type: 'figma' },
    },
    {
      id: 'screen-test-pattern',
      kind: 'video',
      path: videoPath,
      width: VIDEO.width,
      height: VIDEO.height,
      fps: 24,
      durationSec: VIDEO.seconds,
      frameCount: VIDEO.seconds * 24,
      hasAudio: false,
      placeholder: true,
      label: 'ffmpeg test pattern',
      source: generated,
    },
  ];

  const fixture = JSON.parse(await readFile(path.join(repoRoot, 'projects/parents-school-pickup.muse.json'), 'utf8'));
  const project = parseProject({ ...fixture, id: 'phone-asset', name: 'Phone asset kit (dev)' });
  const screens: Record<string, PhoneBeat['screen']> = {
    'payoff-phone': [{ kind: 'image', atFrame: 0, asset: 'screen-figma-reference', fit: 'top' }],
    'thread-phone': [{ kind: 'video', atFrame: 0, asset: 'screen-test-pattern', trimInFrame: 0 }],
  };
  project.assets.push(...assets);
  project.beats = project.beats
    .filter((b) => b.type !== 'scene')
    .map((b) =>
      b.type === 'phone'
        ? { ...b, enabled: true, device: { kind: 'asset' as const, asset: 'device-test-kit' }, screen: screens[b.id] ?? b.screen }
        : b,
    );
  await writeFile(path.join(repoRoot, 'projects/dev/phone-asset.muse.json'), JSON.stringify(project, null, 2) + '\n');
  console.log(`kit ${kit.width}x${kit.height}, screen ${JSON.stringify(kit.spec)} → ${OUT}; project projects/dev/phone-asset.muse.json`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
