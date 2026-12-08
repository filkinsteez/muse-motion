// Dev-only Playwright check of the stage interactions, the collapsible asset bin and playback wrap-around:
//   npx tsx src/editor/dev/stage-e2e.ts        (OUT=/tmp/muse-stage-e2e, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports, edits a throwaway duplicate of the fixture and deletes it afterwards.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';

const OUT = process.env.OUT ?? '/tmp/muse-stage-e2e';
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
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-stage-e2e-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-stage-e2e-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixturePath = path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json');
const fixtureBefore = readFileSync(fixturePath, 'utf8');
type Card = { id: string; type: string; text: string; positions?: Record<string, { x: number; y: number }> };
const card = (): Card => (JSON.parse(readFileSync(projectFile, 'utf8')) as { beats: Card[] }).beats.find((b) => b.type === 'card')!;

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, name) });
const storeFrame = (page: Page) =>
  page.evaluate(async (url) => ((await import(/* @vite-ignore */ url)) as { getState: () => { frame: number } }).getState().frame, '/src/editor/store.ts');

async function waitSaved(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid=save-status][data-status=dirty], [data-testid=save-status][data-status=saving]', { timeout: 3000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid=save-status][data-status=saved]', { timeout: 15000 });
}

async function goTo(page: Page, frame: number): Promise<void> {
  await page.getByTestId('timecode').locator('button').click();
  const input = page.getByTestId('frame-input');
  await input.fill(`${frame}f`);
  await input.press('Enter');
  await page.waitForTimeout(700);
}

let browser: Browser | undefined;
const consoleErrors: string[] = [];
const networkErrors: string[] = [];
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: !process.env.HEADED });
  const context = await browser.newContext({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) networkErrors.push(`${r.status()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => {
    // a <video> that leaves the stage cancels its range request; that's the browser, not an error
    const benign = r.failure()?.errorText === 'net::ERR_ABORTED' && r.resourceType() === 'media';
    if (!benign) networkErrors.push(`failed ${r.failure()?.errorText} ${r.url()}`);
  });

  await step('load', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(1500);
    check('load the duplicate', true, projectId);
  });

  await step('asset bin header and collapse', async () => {
    const header = page.getByTestId('assets-header');
    await header.screenshot({ path: path.join(OUT, 'assets-header.png') });
    const label = await header.locator('span').first().innerText();
    const hb = (await header.boundingBox())!;
    const bb = (await page.getByTestId('collapse-assets').boundingBox())!;
    check('header: "Assets" on the left, collapse button on the right', label === 'Assets' && bb.x > hb.x + hb.width - 48, `label “${label}”, button at ${Math.round(bb.x - hb.x)}/${Math.round(hb.width)} px`);
    await shot(page, 'assets-open.png');

    // 9:16 is limited by height, so measure the growth in 16:9
    await page.getByRole('radio', { name: '16:9' }).click();
    await page.waitForTimeout(600);
    const stageBefore = (await page.getByTestId('stage').boundingBox())!;
    await page.getByTestId('collapse-assets').click();
    await page.waitForTimeout(500);
    const panel = (await page.getByTestId('panel-left').boundingBox())!;
    const stageAfter = (await page.getByTestId('stage').boundingBox())!;
    const rail = await page.getByTestId('assets-rail').isVisible();
    await shot(page, 'assets-collapsed.png');
    check('collapse leaves a slim rail and the stage grows', panel.width < 48 && rail && stageAfter.width > stageBefore.width, `rail ${Math.round(panel.width)} px · 16:9 stage ${Math.round(stageBefore.width)}→${Math.round(stageAfter.width)} px`);
    await page.getByTestId('expand-assets').click();
    await page.waitForTimeout(500);
    const fromRail = (await page.getByTestId('panel-left').boundingBox())!;
    check('clicking the rail label opens the bin', fromRail.width >= 200, `${Math.round(fromRail.width)} px`);
    await page.getByTestId('collapse-assets').click();
    await page.waitForTimeout(500);
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(400);

    await page.keyboard.press('Meta+b');
    await page.waitForTimeout(500);
    const reopened = (await page.getByTestId('panel-left').boundingBox())!;
    check('⌘B brings it back at a sensible width', reopened.width >= 200 && reopened.width <= 300, `${Math.round(reopened.width)} px`);

    // dragging the handle shut collapses too
    const handle = page.locator('[data-slot=resizable-handle]').first();
    const h = (await handle.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x - 120, h.y + h.height / 2, { steps: 8 });
    await page.mouse.move(h.x - 230, h.y + h.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const dragged = (await page.getByTestId('panel-left').boundingBox())!;
    check('dragging the handle shut collapses it to the rail', dragged.width < 48 && (await page.getByTestId('assets-rail').isVisible()), `${Math.round(dragged.width)} px`);
    await page.getByTestId('expand-assets').click();
    await page.waitForTimeout(400);
  });

  await step('end card: drag with snap guides and ghost UI', async () => {
    await page.getByTestId('beat-end-card').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(900);
    const hit = page.getByTestId('overlay-card-text');
    const r = (await hit.boundingBox())!;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 30, cy + 2, { steps: 6 });
    await page.mouse.move(cx + 70, cy + 3, { steps: 6 });
    await page.waitForTimeout(250);
    const yOnly = (await page.getByTestId('snap-guide-y').count()) === 1 && (await page.getByTestId('snap-guide-x').count()) === 0;
    const ghost = (await page.locator('[data-testid=ghost-platform] [data-testid=platform-overlay]').count()) === 1;
    await shot(page, 'card-drag-snap-y.png');
    await page.mouse.move(cx + 4, cy + 3, { steps: 6 });
    await page.waitForTimeout(250);
    const both = (await page.getByTestId('snap-guide-x').count()) === 1 && (await page.getByTestId('snap-guide-y').count()) === 1;
    await shot(page, 'card-drag-snap-center.png');
    await page.mouse.move(cx + 70, cy + 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const ghostGone = (await page.locator('[data-testid=ghost-platform] [data-testid=platform-overlay]').count()) === 0;
    check('dragging shows the pink guide on the snapped axis and the ghost Reels UI', yOnly && both && ghost && ghostGone, `y only ${yOnly} · both ${both} · ghost ${ghost} · ghost gone after ${ghostGone}`);
    await waitSaved(page);
    const moved = card().positions?.['9x16'];
    check('the card position is saved for 9:16', !!moved && moved.x > 540 && moved.y > 960, JSON.stringify(moved));
    await page.getByTestId('card-reset-center').click();
    await waitSaved(page);
    check('Reset center puts it back', card().positions === undefined);
  });

  await step('inline edit', async () => {
    const hit = page.getByTestId('overlay-card-text');
    await hit.dblclick();
    const editor = page.getByTestId('inline-text-editor');
    await editor.waitFor({ timeout: 3000 });
    await editor.fill('Get more done together.');
    await shot(page, 'card-inline-edit.png');
    const frameBefore = await storeFrame(page);
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    const frameAfter = await storeFrame(page);
    await editor.press('Enter');
    await waitSaved(page);
    check('typing in the inline editor doesn’t move the playhead', frameBefore === frameAfter, `${frameBefore} → ${frameAfter}`);
    check('Enter saves the card text', card().text === 'Get more done together.', card().text);
    await hit.dblclick();
    await page.getByTestId('inline-text-editor').fill('Nope');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check('Escape cancels', card().text === 'Get more done together.' && (await page.getByTestId('inline-text-editor').count()) === 0);
  });

  await step('playback wraps around without errors', async () => {
    consoleErrors.length = 0;
    networkErrors.length = 0;
    const duration = await page.evaluate(
      async ([actionsUrl, storeUrl]) => {
        const actions = (await import(/* @vite-ignore */ actionsUrl)) as { getTimeline: (p: unknown) => { durationFrames: number } };
        const store = (await import(/* @vite-ignore */ storeUrl)) as { getState: () => { project: unknown } };
        return actions.getTimeline(store.getState().project).durationFrames;
      },
      ['/src/editor/actions.ts', '/src/editor/store.ts'],
    );
    await goTo(page, duration - 8);
    await page.getByTestId('play').click();
    await page.waitForTimeout(1500);
    const after = await storeFrame(page);
    await page.getByTestId('play').click();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(800);
    check('playing past the last frame loops to the start', after < 40, `${duration - 8} → ${after} (of ${duration})`);
    check('no console errors around the loop', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
    check('no network errors around the loop', networkErrors.length === 0, networkErrors.slice(0, 3).join(' | '));
  });
} finally {
  await browser?.close();
  await vite.close();
  api.close();
  rmSync(cacheDir, { recursive: true, force: true });
  if (existsSync(projectFile)) rmSync(projectFile);
  rmSync(path.join(repoRoot, 'projects', 'versions', projectId), { recursive: true, force: true });
}

check('fixture untouched', readFileSync(fixturePath, 'utf8') === fixtureBefore);
check('duplicate deleted', !existsSync(projectFile));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
