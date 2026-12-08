/// <reference types="node" />
// Renders clean 9:16 stills of a project, measures which platform UI groups the phone, bubbles, and end card
// overlap, and screenshots dev/overlays-sheet.html (contact sheets and full-size composites with safe zones).
//   npx tsx src/overlays/platform/dev/capture.ts [--project projects/parents-school-pickup.muse.json]
//     [--frames 40,215,395] [--labels "Phone,Scene,End card"] [--port 5209 | --url http://127.0.0.1:5209]
//     [--stills <folder of clean stills named *_000040.png>] [--out <folder>] [--locale en-US]
// Default --out: exports/<projectId>/overlay-review-<YYYYMMDD-HHMMSS>/ with collisions.{json,md} and PNGs.
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import type { Browser, Page } from 'playwright';
import { PagePool, launchBrowser, renderPageUrl } from '../../../../server/render/browser';
import { REPO_ROOT, repoUrlPath, resolveRepoPath, timestampDirName } from '../../../../server/render/paths';
import { runRenderJob } from '../../../../server/render/renderJob';
import { startRenderServer, type RenderServer } from '../../../../server/render/viteServer';
import { deviceLayout, phoneScreenRect } from '../../../compositions/device/geometry';
import type { BubbleBox } from '../../../engine/contracts';
import { FORMATS, safeRect } from '../../../engine/formats';
import { parseProject, type Project, type Rect } from '../../../engine/schema';
import { beatAt, buildTimeline } from '../../../engine/timeline';
import { PLATFORM_IDS, PLATFORM_LABELS, PLATFORM_SAFE_ZONES, platformUi, platformUiHits, safeZoneRect, unionSafeZone, type PlatformId } from '../platforms';
import type { SheetWindow } from './sheetApi';

const FORMAT = FORMATS['9x16'];

interface Element {
  frame: number;
  beat: string;
  name: string;
  rect: Rect;
}

type Sides = { top: number; right: number; bottom: number; left: number };

interface PlatformResult {
  hits: { region: string; overlap: Rect }[];
  /** Distance to the nearest UI group when nothing overlaps. */
  clearance: number | null;
  beyondSafe: Sides;
}

const round = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });

function beyond(rect: Rect, safe: Rect): Sides {
  return {
    top: Math.max(0, Math.round(safe.y - rect.y)),
    right: Math.max(0, Math.round(rect.x + rect.width - (safe.x + safe.width))),
    bottom: Math.max(0, Math.round(rect.y + rect.height - (safe.y + safe.height))),
    left: Math.max(0, Math.round(safe.x - rect.x)),
  };
}

function gap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
  const dy = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
}

/** Horizontal bands of rows (from `fromY`) that differ from the top-left pixel, merged across gaps of up to `maxGap` rows. */
function inkBands(png: PNG, opts: { fromY?: number; tolerance?: number; maxGap?: number } = {}): Rect[] {
  const { fromY = 0, tolerance = 30, maxGap = 6 } = opts;
  const { width, height, data } = png;
  const bg = [data[0]!, data[1]!, data[2]!];
  const bands: Rect[] = [];
  let band: { y0: number; y1: number; x0: number; x1: number } | null = null;
  let blank = 0;
  for (let y = Math.max(0, Math.round(fromY)); y < height; y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (Math.abs(data[i]! - bg[0]!) + Math.abs(data[i + 1]! - bg[1]!) + Math.abs(data[i + 2]! - bg[2]!) > tolerance) {
        if (x0 < 0) x0 = x;
        x1 = x;
      }
    }
    if (x0 >= 0) {
      band = band ? { y0: band.y0, y1: y, x0: Math.min(band.x0, x0), x1: Math.max(band.x1, x1) } : { y0: y, y1: y, x0, x1 };
      blank = 0;
    } else if (band && ++blank > maxGap) {
      bands.push({ x: band.x0, y: band.y0, width: band.x1 - band.x0 + 1, height: band.y1 - band.y0 + 1 });
      band = null;
    }
  }
  if (band) bands.push({ x: band.x0, y: band.y0, width: band.x1 - band.x0 + 1, height: band.y1 - band.y0 + 1 });
  return bands;
}

function union(rects: Rect[]): Rect {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function elementsAt(project: Project, frame: number, still: PNG, boxes: BubbleBox[]): Element[] {
  const active = beatAt(buildTimeline(project), frame);
  if (!active) return [];
  const { beat } = active;
  switch (beat.type) {
    case 'phone': {
      const body = deviceLayout(project, beat, FORMAT).body;
      const out: Element[] = [
        { frame, beat: beat.id, name: 'phone body (at rest)', rect: body },
        { frame, beat: beat.id, name: 'phone screen', rect: phoneScreenRect(project, beat, FORMAT) },
      ];
      // Text drawn below the device, e.g. the PLACEHOLDER DEVICE label; the offset and tolerance skip the soft shadow.
      const below = inkBands(still, { fromY: body.y + body.height + 24, tolerance: 120 });
      below.forEach((rect, i) => out.push({ frame, beat: beat.id, name: below.length > 1 ? `label under phone ${i + 1}` : 'label under phone', rect }));
      return out;
    }
    case 'scene':
      return boxes
        .filter((b) => b.beatId === beat.id && frame >= b.visibleFrom && frame < b.visibleTo)
        .map((b) => ({ frame, beat: beat.id, name: `bubble ${b.lineId} (${b.speaker})`, rect: b.rect }));
    case 'card': {
      const bands = inkBands(still);
      return bands.length ? [{ frame, beat: beat.id, name: 'end card text', rect: union(bands) }] : [];
    }
    default: {
      const unreachable: never = beat;
      throw new Error(`Unknown beat: ${JSON.stringify(unreachable)}`);
    }
  }
}

function analyze(element: Element, platform: PlatformId): PlatformResult {
  const hits = platformUiHits(platform, element.rect).map((h) => ({ region: h.region, overlap: round(h.overlap) }));
  const regions = Object.values(platformUi(platform));
  return {
    hits,
    clearance: hits.length ? null : Math.round(Math.min(...regions.map((r) => gap(element.rect, r)))),
    beyondSafe: beyond(element.rect, safeZoneRect(PLATFORM_SAFE_ZONES[platform])),
  };
}

interface SelfCheck {
  parts: number;
  /** Pairs of overlay parts (labels, icons, avatars…) whose boxes overlap. */
  overlaps: string[];
  /** Fitted text whose rendered width exceeds its data-max-width. */
  overflows: string[];
}

/** Measures the overlay's tagged parts in the browser (single overlay at 1:1 on the page). */
function overlaySelfCheck(page: Page): Promise<SelfCheck> {
  return page.evaluate(() => {
    const svg = document.querySelector('svg[data-testid="platform-overlay"]')!;
    const parts = [...svg.querySelectorAll('[data-part]')].map((el) => ({ name: el.getAttribute('data-part')!, r: el.getBoundingClientRect() }));
    const overlaps: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i]!.r;
        const b = parts[j]!.r;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 0.5 && h > 0.5) overlaps.push(`${parts[i]!.name} × ${parts[j]!.name} (${Math.round(w)}×${Math.round(h)})`);
      }
    }
    const overflows = [...svg.querySelectorAll<SVGTextElement>('text[data-max-width]')].flatMap((el) => {
      const width = el.getComputedTextLength();
      const max = Number(el.getAttribute('data-max-width'));
      return width > max ? [`${el.getAttribute('data-part')}: ${Math.round(width)} px > ${max} px`] : [];
    });
    return { parts: parts.length, overlaps, overflows };
  });
}

function sidesText(s: Sides): string {
  const parts = (Object.entries(s) as [keyof Sides, number][]).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`);
  return parts.length ? parts.join(', ') : 'inside';
}

function cellText(r: PlatformResult): string {
  if (!r.hits.length) return `clear (${r.clearance} px)`;
  return r.hits.map((h) => `**${h.region}** ${h.overlap.width}×${h.overlap.height}`).join('<br>');
}

async function cleanStills(opts: { project: Project; projectPath: string; frames: number[]; locale: string; baseUrl: string; runDir: string; stills?: string }): Promise<Map<number, string>> {
  const found = new Map<number, string>();
  if (opts.stills) {
    const dir = resolveRepoPath(opts.stills);
    for (const file of await readdir(dir)) {
      const m = /_(\d{6})\.png$/.exec(file);
      if (m && !file.includes('_REVIEW-')) found.set(Number(m[1]), path.join(dir, file));
    }
  } else {
    const result = await runRenderJob(
      {
        projectPath: opts.projectPath,
        formats: ['9x16'],
        layers: ['combined'],
        locales: [opts.locale],
        outputs: { pngSequence: false, prores: false, mp4: false, stills: opts.frames },
        outDir: path.join(opts.runDir, 'render'),
        concurrency: 2,
      },
      () => undefined,
      { baseUrl: opts.baseUrl },
    );
    for (const file of result.outputs) {
      const m = /_(\d{6})\.png$/.exec(file);
      if (m) found.set(Number(m[1]), file);
    }
  }
  const out = new Map<number, string>();
  for (const frame of opts.frames) {
    const src = found.get(frame);
    if (!src) throw new Error(`No clean still for frame ${frame}${opts.stills ? ` in ${opts.stills}` : ''}`);
    const dest = path.join(opts.runDir, `f${frame}.png`);
    await copyFile(src, dest);
    out.set(frame, dest);
  }
  return out;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      project: { type: 'string', default: 'projects/parents-school-pickup.muse.json' },
      frames: { type: 'string', default: '40,215,395' },
      labels: { type: 'string', default: 'Phone beat,Scene (all bubbles),End card' },
      port: { type: 'string', default: '5209' },
      url: { type: 'string' },
      stills: { type: 'string' },
      out: { type: 'string' },
      locale: { type: 'string' },
    },
  });
  const frames = values.frames.split(',').map((s) => Number(s.trim()));
  if (frames.some((f) => !Number.isInteger(f) || f < 0)) throw new Error(`--frames expects whole frame numbers, got "${values.frames}"`);
  const labels = values.labels.split(',').map((s) => s.trim());
  const projectAbs = resolveRepoPath(values.project);
  const project = parseProject(JSON.parse(await readFile(projectAbs, 'utf8')));
  const locale = values.locale ?? project.defaultLocale;
  const stamp = timestampDirName();
  const outDir = values.out ? path.resolve(values.out) : path.join(REPO_ROOT, 'exports', project.id, `overlay-review-${stamp}`);
  const runDir = path.join(REPO_ROOT, 'cache', 'overlays-dev', `${stamp}-${process.pid}`);
  await mkdir(outDir, { recursive: true });
  await mkdir(runDir, { recursive: true });

  let server: RenderServer | undefined;
  let browser: Browser | undefined;
  try {
    let baseUrl = values.url;
    if (!baseUrl) {
      const port = Number(values.port);
      server = await startRenderServer({ repoRoot: REPO_ROOT, port, cacheDir: path.join(REPO_ROOT, 'node_modules', `.vite-overlays-${port}`) });
      baseUrl = server.url;
    }
    console.log(`capture: ${project.id} r${project.revision} via ${baseUrl}`);
    const stills = await cleanStills({ project, projectPath: projectAbs, frames, locale, baseUrl, runDir, stills: values.stills });
    browser = await launchBrowser();

    const pool = await PagePool.create(browser, FORMAT, 1);
    let boxes: BubbleBox[] = [];
    try {
      const { pages } = await pool.load(renderPageUrl(baseUrl, { project: repoUrlPath(projectAbs), format: '9x16', layer: 'combined', locale }), false, 1);
      boxes = (await pages[0]!.diagnostics({ bubbleBoxes: true, timeoutMs: 30_000 }))?.bubbleBoxes ?? [];
    } finally {
      await pool.close();
    }

    const elements: Element[] = [];
    for (const frame of frames) elements.push(...elementsAt(project, frame, PNG.sync.read(await readFile(stills.get(frame)!)), boxes));
    const formatSafe = safeRect('9x16');
    const unionSafe = safeZoneRect(unionSafeZone());
    const report = {
      project: { id: project.id, revision: project.revision, updatedAt: project.updatedAt, locale },
      safeZones: { ...PLATFORM_SAFE_ZONES, union: unionSafeZone(), formats9x16: FORMAT.safe },
      elements: elements.map((el) => ({
        ...el,
        rect: round(el.rect),
        platforms: Object.fromEntries(PLATFORM_IDS.map((p) => [p, analyze(el, p)])),
        beyondFormatSafe: beyond(el.rect, formatSafe),
        beyondUnionSafe: beyond(el.rect, unionSafe),
      })),
    };
    await writeFile(path.join(outDir, 'collisions.json'), `${JSON.stringify(report, null, 2)}\n`);

    const md = [
      `# Platform UI collisions: ${project.id} r${project.revision} (${locale})`,
      '',
      'Overlap is the intersecting box in canvas px (1080x1920); "clear (N px)" is the distance to the nearest UI group.',
      '',
      `| Frame | Element | Rect (x, y, w, h) | ${PLATFORM_IDS.map((p) => PLATFORM_LABELS[p]).join(' | ')} | Outside formats.ts safe | Outside union safe |`,
      `|---|---|---|${PLATFORM_IDS.map(() => '---').join('|')}|---|---|`,
      ...report.elements.map((el) => {
        const r = el.rect;
        const cells = PLATFORM_IDS.map((p) => cellText(el.platforms[p]!));
        return `| ${el.frame} | ${el.name} | ${r.x}, ${r.y}, ${r.width}, ${r.height} | ${cells.join(' | ')} | ${sidesText(el.beyondFormatSafe)} | ${sidesText(el.beyondUnionSafe)} |`;
      }),
      '',
    ].join('\n');
    await writeFile(path.join(outDir, 'collisions.md'), md);
    console.log(md);

    const frameUrls = frames.map((f) => repoUrlPath(stills.get(f)!)).join(',');
    const sheetUrl = (query: Record<string, string>) => `${baseUrl}/dev/overlays-sheet.html?${new URLSearchParams(query).toString()}`;
    const checks = new Map<PlatformId, SelfCheck>();
    const shoot = async (url: string, file: string, viewport: { width: number; height: number }, check?: PlatformId) => {
      const page = await browser!.newPage({ viewport, deviceScaleFactor: 1 });
      try {
        page.on('pageerror', (err) => console.error(`[sheet] ${err.message}`));
        await page.goto(url, { waitUntil: 'load' });
        const info = await page.evaluate(() => (window as SheetWindow).__overlaySheet!.ready);
        if (info.failed.length) throw new Error(`Sheet images failed to load: ${info.failed.join(', ')}`);
        await page.locator('#sheet').screenshot({ path: file });
        if (check && !checks.has(check)) checks.set(check, await overlaySelfCheck(page));
        console.log(file);
      } finally {
        await page.close();
      }
    };
    const sheetSize = { width: 24 * 2 + 120 + 4 * 324 + 4 * 14, height: 24 * 2 + 60 + frames.length * (576 + 14) };
    const common = { frames: frameUrls, labels: labels.slice(0, frames.length).join(','), platforms: `none,${PLATFORM_IDS.join(',')}` };
    await shoot(sheetUrl(common), path.join(outDir, 'sheet.png'), sheetSize);
    await shoot(sheetUrl({ ...common, safe: '1' }), path.join(outDir, 'sheet-safe.png'), sheetSize);
    for (const frame of frames) {
      for (const platform of PLATFORM_IDS) {
        const query = { frames: repoUrlPath(stills.get(frame)!), platforms: platform, chrome: '0', scale: '1', safe: '1' };
        await shoot(sheetUrl(query), path.join(outDir, `${platform}_f${frame}_safe.png`), { width: FORMAT.width, height: FORMAT.height }, platform);
      }
    }
    const selfCheck = Object.fromEntries(checks);
    await writeFile(path.join(outDir, 'overlay-self-check.json'), `${JSON.stringify(selfCheck, null, 2)}\n`);
    for (const [platform, check] of checks) {
      const problems = [...check.overlaps, ...check.overflows];
      console.log(`self-check ${platform}: ${check.parts} parts, ${check.overlaps.length} overlaps, ${check.overflows.length} overflows${problems.length ? `\n  ${problems.join('\n  ')}` : ''}`);
    }
    console.log(`capture: done → ${outDir}`);
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    await rm(runDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().then(
  () => process.exit(0),
  (err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : err);
    process.exit(1);
  },
);
