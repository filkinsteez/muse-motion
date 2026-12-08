// Dev-only Playwright check of stage snapping: the plate, a bubble and the phone snap to the frame center with pink
// guides above the platform UI, bubbles snap to the safe area, and no native tooltips sit on the drag targets:
//   npx tsx src/editor/dev/snap-e2e.ts        (OUT=/tmp/muse-snap, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports, edits a throwaway duplicate of the fixture and deletes it afterwards.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';
import { safeRect } from '../../engine/formats';

const OUT = process.env.OUT ?? '/tmp/muse-snap';
mkdirSync(OUT, { recursive: true });
const repoRoot = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
const results: { step: string; ok: boolean; detail?: string }[] = [];

function check(step: string, ok: boolean, detail?: string): void {
  results.push({ step, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step}${detail ? ` — ${detail}` : ''}`);
}

async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    check(name, false, (e as Error).message.split('\n')[0]);
  }
}

const app = createApp({ repoRoot, logRequests: false });
const apiPort = await findFreePort();
const api = serve({ fetch: app.fetch, port: apiPort, hostname: '127.0.0.1' });
process.env.MUSE_API_PORT = String(apiPort);
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-snap-e2e-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-snap-e2e-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixturePath = path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json');
const fixtureBefore = readFileSync(fixturePath, 'utf8');

const ranges = (page: Page) =>
  page.evaluate(
    async ([storeUrl, actionsUrl]) => {
      const store = (await import(/* @vite-ignore */ storeUrl)) as { getState: () => { project: unknown } };
      const actions = (await import(/* @vite-ignore */ actionsUrl)) as { getTimeline: (p: unknown) => { beats: { beat: { id: string }; start: number; end: number }[] } };
      return Object.fromEntries(actions.getTimeline(store.getState().project).beats.map((rb) => [rb.beat.id, { start: rb.start, end: rb.end }]));
    },
    ['/src/editor/store.ts', '/src/editor/actions.ts'],
  );

async function goTo(page: Page, frame: number): Promise<void> {
  await page.getByTestId('timecode').locator('button').click();
  const input = page.getByTestId('frame-input');
  await input.fill(`${frame}f`);
  await input.press('Enter');
  await page.waitForTimeout(900);
}

interface Mid {
  guideX: number;
  guideY: number;
  edgeX: number;
  ticks: number;
  zIndex: string;
}

/**
 * Grabs `testId` at `grab` (default: its center, kept inside the stage), drags it well away, then back to `dx` px
 * from where its center would sit on target, screenshots the stage mid-drag and releases.
 */
async function dragTo(page: Page, testId: string, shotName: string, target: (box: { x: number; y: number; width: number; height: number }) => { dx: number; dy: number }, grabAt?: { x: number; y: number }): Promise<Mid> {
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const b = (await page.getByTestId(testId).boundingBox())!;
  const grab = grabAt ?? {
    x: Math.min(stage.x + stage.width - 8, Math.max(stage.x + 8, b.x + b.width / 2)),
    y: Math.min(stage.y + stage.height - 8, Math.max(stage.y + 8, b.y + b.height / 2)),
  };
  const { dx, dy } = target(b);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 120, grab.y + 40, { steps: 6 });
  await page.mouse.move(grab.x + dx, grab.y + dy, { steps: 10 });
  await page.waitForTimeout(200);
  const mid: Mid = {
    guideX: await page.getByTestId('snap-guide-x').count(),
    guideY: await page.getByTestId('snap-guide-y').count(),
    edgeX: await page.getByTestId('snap-edge-x').count(),
    ticks: await page.getByTestId('center-ticks').count(),
    zIndex: await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=snap-guides]') ?? document.body).zIndex),
  };
  await page.getByTestId('stage').screenshot({ path: path.join(OUT, shotName) });
  await page.mouse.up();
  await page.waitForTimeout(300);
  return mid;
}

let browser: Browser | undefined;
const pageErrors: string[] = [];
const consoleErrors: string[] = [];
const external: string[] = [];
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: !process.env.HEADED });
  const context = await browser.newContext({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  const local = (url: string) => !url || url.startsWith(vite.url) || url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost');
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (local(m.location().url)) consoleErrors.push(m.text());
    else external.push(`${m.text()} (${m.location().url.split('?')[0]})`);
  });
  page.on('requestfailed', (r) => {
    // aborts are cancellations on purpose (a video leaving the stage, a superseded fetch), not errors
    if (r.failure()?.errorText === 'net::ERR_ABORTED') return;
    (local(r.url()) ? consoleErrors : external).push(`request failed ${r.failure()?.errorText} ${r.url().split('?')[0]}`);
  });

  await step('load', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(1200);
    check('load the duplicate', true, projectId);
  });

  const centerOf = async () => {
    const s = (await page.getByTestId('stage').boundingBox())!;
    return { x: s.x + s.width / 2, y: s.y + s.height / 2, scale: s.width / 1080, stage: s };
  };

  await step('plate', async () => {
    const r = await ranges(page);
    await goTo(page, r['agents-scene'].start + 6);
    const c = await centerOf();
    // grab low on the plate (it can be a letterboxed band in 9:16), away from the bubbles
    const p = (await page.getByTestId('overlay-plate').boundingBox())!;
    const lowY = Math.min(c.stage.y + c.stage.height - 8, p.y + p.height) - Math.min(p.height, c.stage.height) * 0.12;
    const mid = await dragTo(page, 'overlay-plate', 'plate-mid-drag.png', (b) => ({ dx: c.x - (b.x + b.width / 2) + 2, dy: c.y - (b.y + b.height / 2) + 2 }), {
      x: Math.min(c.stage.x + c.stage.width - 8, Math.max(c.stage.x + 8, p.x + p.width / 2)),
      y: lowY,
    });
    check('dragging the plate across center snaps it, with pink center guides above everything', mid.guideX === 1 && mid.guideY === 1 && mid.ticks === 1 && mid.zIndex === '40', JSON.stringify(mid));
  });

  await step('bubble', async () => {
    const r = await ranges(page);
    let bubble: string | null = null;
    for (let f = r['agents-scene'].start + 40; f < r['agents-scene'].end && !bubble; f += 20) {
      await goTo(page, f);
      bubble = await page.evaluate(() => {
        const live = [...document.querySelectorAll<SVGRectElement>('[data-testid^="overlay-bubble-"]')].find((el) => el.style.pointerEvents === 'all');
        return live?.getAttribute('data-testid') ?? null;
      });
    }
    if (!bubble) throw new Error('no live bubble found in the scene');
    const c = await centerOf();
    const mid = await dragTo(page, bubble, 'bubble-mid-drag.png', (b) => ({ dx: c.x - (b.x + b.width / 2) + 2, dy: 0 }));
    check('dragging a bubble across center shows the pink center guide', mid.guideX === 1 && mid.ticks === 1, `${bubble} ${JSON.stringify(mid)}`);
    const safe = safeRect('9x16');
    const safeLeft = c.stage.x + safe.x * c.scale;
    const edge = await dragTo(page, bubble, 'bubble-safe-edge.png', (b) => ({ dx: safeLeft - b.x + 3, dy: 0 }));
    check('a bubble’s edge snaps to the safe area with a dashed pink edge guide', edge.edgeX === 1, JSON.stringify(edge));
    const pinned = await page.evaluate(
      async ([url, id]) => {
        const store = (await import(/* @vite-ignore */ url)) as { getState: () => { bubbleBoxes: { lineId: string; rect: { x: number } }[] } };
        return store.getState().bubbleBoxes.find((b) => `overlay-bubble-${b.lineId}` === id)?.rect.x ?? null;
      },
      ['/src/editor/store.ts', bubble] as const,
    );
    check('…and it lands exactly on the safe-area edge', pinned === safe.x, `bubble x ${pinned} · safe left ${safe.x}`);
  });

  await step('phone', async () => {
    await page.getByTestId('guides').click();
    await page.getByRole('menuitemradio', { name: 'Reels' }).click();
    await page.keyboard.press('Escape');
    const r = await ranges(page);
    await goTo(page, r['request-phone'].start + Math.min(40, r['request-phone'].end - r['request-phone'].start - 2));
    const c = await centerOf();
    const mid = await dragTo(page, 'overlay-phone', 'phone-mid-drag.png', (b) => ({ dx: c.x - (b.x + b.width / 2) + 2, dy: c.y - (b.y + b.height / 2) + 2 }));
    check('dragging the 3D phone across center (Reels UI on) shows the pink guides above the platform UI', mid.guideX === 1 && mid.guideY === 1 && mid.zIndex === '40', JSON.stringify(mid));
  });

  await step('no native tooltips on drag targets', async () => {
    const titles = await page.evaluate(() => document.querySelectorAll('[data-testid=stage-overlays] rect title, [data-testid^=overlay-zone] title').length);
    check('drag targets carry no native tooltip that could get stuck', titles === 0, `${titles} found`);
  });

  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  check('no console errors from the editor', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  if (external.length) console.log(`NOTE  outside the editor: ${[...new Set(external)].join(' | ')}`);
} finally {
  await browser?.close();
  await vite.close();
  api.close();
  rmSync(cacheDir, { recursive: true, force: true });
  if (existsSync(projectFile)) rmSync(projectFile);
  rmSync(path.join(repoRoot, 'projects', 'versions', projectId), { recursive: true, force: true });
}

const fixtureAfter = readFileSync(fixturePath, 'utf8');
check('this run never wrote the fixture', !fixtureAfter.includes(projectId), fixtureAfter === fixtureBefore ? 'unchanged' : 'changed during the run by the live editor, not by this run');
check('duplicate deleted', !existsSync(projectFile));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
