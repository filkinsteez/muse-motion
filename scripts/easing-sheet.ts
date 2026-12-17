// Renders a shareable reference sheet of every registered easing curve, sampled from src/engine/easing.ts:
//   npx tsx scripts/easing-sheet.ts [--out cache/qc/easing-curves.png]
// Each card graphs progress (up) over time (right) against the dashed linear diagonal, and a strip below places a dot
// at evenly spaced moments: bunched dots are slow, spread dots are fast.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launchBrowser } from '../server/render/browser';
import { EASING_IDS, EASING_PROGRESS_RANGE, easingLabel, easingPath, easingPlot } from '../src/editor-s2/components/easingCurve';
import { EASINGS } from '../src/engine/easing';
import type { EasingPreset } from '../src/engine/schema';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CARD_WIDTH = 300;
const GRAPH_HEIGHT = 176;
const PLOT = { x: 16, y: 14, width: CARD_WIDTH - 32, height: GRAPH_HEIGHT - 28 };
const STRIP_HEIGHT = 30;
const MOMENTS = 13;
const ACCENT = '#6f97f7';
const COLUMNS = 4;

function graphSvg(easing: EasingPreset): string {
  const plot = easingPlot(PLOT);
  const [x0, x1, y0, y1] = [plot.x(0), plot.x(1), plot.y(0), plot.y(1)];
  const quarters = [0.25, 0.5, 0.75];
  const grid = [
    ...quarters.map((q) => `<line x1="${plot.x(q)}" y1="${y0}" x2="${plot.x(q)}" y2="${y1}" />`),
    ...quarters.map((q) => `<line x1="${x0}" y1="${plot.y(q)}" x2="${x1}" y2="${plot.y(q)}" />`),
  ].join('');
  return `<svg width="${CARD_WIDTH}" height="${GRAPH_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${GRAPH_HEIGHT}">
    <rect x="${x0}" y="${y1}" width="${x1 - x0}" height="${y0 - y1}" rx="3" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.09)" />
    <g stroke="rgba(255,255,255,0.05)" stroke-width="1">${grid}</g>
    <line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="rgba(255,255,255,0.3)" stroke-width="1.25" stroke-dasharray="4 4" />
    <path d="${easingPath(easing, plot, 160)}" fill="none" stroke="${ACCENT}" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${x0}" cy="${plot.y(EASINGS[easing](0))}" r="3.5" fill="#f2f2f2" />
    <circle cx="${x1}" cy="${plot.y(EASINGS[easing](1))}" r="3.5" fill="#f2f2f2" />
  </svg>`;
}

function stripSvg(easing: EasingPreset): string {
  const { min, max } = EASING_PROGRESS_RANGE;
  const x = (progress: number) => PLOT.x + ((progress - min) / (max - min)) * PLOT.width;
  const y = STRIP_HEIGHT / 2;
  const dots = Array.from({ length: MOMENTS }, (_, i) => {
    const t = i / (MOMENTS - 1);
    const opacity = 0.3 + 0.7 * t;
    return `<circle cx="${x(EASINGS[easing](t)).toFixed(2)}" cy="${y}" r="4" fill="${ACCENT}" fill-opacity="${opacity.toFixed(2)}" />`;
  }).join('');
  return `<svg width="${CARD_WIDTH}" height="${STRIP_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${STRIP_HEIGHT}">
    <line x1="${x(0)}" y1="${y}" x2="${x(1)}" y2="${y}" stroke="rgba(255,255,255,0.12)" stroke-width="2" stroke-linecap="round" />
    ${dots}
  </svg>`;
}

function cardHtml(easing: EasingPreset): string {
  return `<div class="card">${graphSvg(easing)}${stripSvg(easing)}
    <div class="name">${easingLabel(easing)}</div><div class="id">${easing}</div></div>`;
}

async function sheetHtml(): Promise<string> {
  const font = await readFile(path.join(repoRoot, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: 'Inter Variable'; font-weight: 100 900; src: url(data:font/woff2;base64,${font.toString('base64')}) format('woff2'); }
    html, body { margin: 0; background: #111111; }
    #sheet { display: inline-block; padding: 32px; color: #f2f2f2; font-family: 'Inter Variable', system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
    h1 { margin: 0 0 6px; font-size: 22px; font-weight: 600; letter-spacing: -0.01em; }
    .legend { margin: 0 0 24px; font-size: 13px; line-height: 1.55; color: #a1a1aa; }
    .grid { display: grid; grid-template-columns: repeat(${Math.min(COLUMNS, EASING_IDS.length)}, ${CARD_WIDTH}px); gap: 16px; }
    .card { padding: 6px 0 16px; background: #1b1b1b; border: 1px solid rgba(255, 255, 255, 0.085); border-radius: 12px; }
    .card svg { display: block; }
    .name { padding: 8px 16px 0; font-size: 15px; font-weight: 600; }
    .id { padding: 2px 16px 0; font: 12px ui-monospace, 'SF Mono', Menlo, monospace; color: #a1a1aa; }
  </style></head><body><div id="sheet">
    <h1>Muse Studio easing curves</h1>
    <div class="legend">Each graph shows progress (up) over time (right); the dashed line is linear for reference.<br />
      The dots underneath are where the moving element sits at ${MOMENTS} evenly spaced moments: bunched = slow, spread = fast.</div>
    <div class="grid">${EASING_IDS.map(cardHtml).join('')}</div>
  </div></body></html>`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string', default: 'cache/qc/easing-curves.png' } } });
  const out = path.resolve(repoRoot, values.out);
  await mkdir(path.dirname(out), { recursive: true });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await page.setContent(await sheetHtml());
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#sheet').screenshot({ path: out });
  } finally {
    await browser.close().catch(() => undefined);
  }
  console.log(`easing-sheet: ${EASING_IDS.length} easings (${EASING_IDS.join(', ')}) → ${path.relative(repoRoot, out)}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
