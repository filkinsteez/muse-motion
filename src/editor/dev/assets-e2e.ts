// Dev-only Playwright check of the asset bin: drag onto the stage and timeline, Finder drops, Use, categories,
// newest-first order, the 3D phone picker and the no-left-stripe rule:
//   npx tsx src/editor/dev/assets-e2e.ts        (OUT=/tmp/muse-assets-e2e, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports, edits a throwaway duplicate of the fixture and deletes it, and anything
// it uploaded, afterwards.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';

const OUT = process.env.OUT ?? '/tmp/muse-assets-e2e';
const UPLOAD_NAME = 'e2e-finder-drop';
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
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-assets-e2e-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-assets-e2e-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixturePath = path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json');
const fixtureBefore = readFileSync(fixturePath, 'utf8');

interface StoreView {
  frame: number;
  selection: { beatId?: string };
  beats: { id: string; type: string; plate?: string; plateTrimInFrame?: number; device?: Record<string, unknown>; screen?: { kind: string; atFrame: number; asset?: string }[] }[];
  assets: { id: string; kind: string; path: string }[];
  ranges: Record<string, { start: number; end: number }>;
}

const view = (page: Page) =>
  page.evaluate(
    async ([storeUrl, actionsUrl]) => {
      const store = (await import(/* @vite-ignore */ storeUrl)) as { getState: () => { frame: number; selection: { beatId?: string }; project: StoreView & object } };
      const actions = (await import(/* @vite-ignore */ actionsUrl)) as { getTimeline: (p: unknown) => { beats: { beat: { id: string }; start: number; end: number }[] } };
      const s = store.getState();
      const ranges = Object.fromEntries(actions.getTimeline(s.project).beats.map((rb) => [rb.beat.id, { start: rb.start, end: rb.end }]));
      return JSON.parse(JSON.stringify({ frame: s.frame, selection: s.selection, beats: s.project.beats, assets: s.project.assets, ranges })) as StoreView;
    },
    ['/src/editor/store.ts', '/src/editor/actions.ts'],
  );
const beatIn = (v: StoreView, id: string) => v.beats.find((b) => b.id === id)!;
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, name) });

async function waitSaved(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid=save-status][data-status=dirty], [data-testid=save-status][data-status=saving]', { timeout: 3000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid=save-status][data-status=saved]', { timeout: 15000 });
}

async function goTo(page: Page, frame: number): Promise<void> {
  await page.getByTestId('timecode').locator('button').click();
  const input = page.getByTestId('frame-input');
  await input.fill(`${frame}f`);
  await input.press('Enter');
  await page.waitForTimeout(600);
}

/** Real mouse drag from `source` to (x, y); `probe` runs while still hovering the target, before the drop. */
async function drag<T>(page: Page, source: Locator, x: number, y: number, probe: () => Promise<T>): Promise<T> {
  await source.scrollIntoViewIfNeeded();
  const s = (await source.boundingBox())!;
  await page.mouse.move(s.x + s.width / 2, s.y + s.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 2 + 12, s.y + s.height * 0.3 + 6, { steps: 3 });
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.move(x + 3, y + 2, { steps: 2 });
  await page.waitForTimeout(200);
  const seen = await probe();
  await page.mouse.up();
  await page.waitForTimeout(500);
  return seen;
}

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tileIds = (page: Page, kind: string) =>
  page.getByTestId(`asset-group-${kind}`).locator('[data-testid^="asset-"][draggable=true]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice('asset-'.length)));

let browser: Browser | undefined;
const pageErrors: string[] = [];
const consoleErrors: string[] = [];
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: !process.env.HEADED });
  const context = await browser.newContext({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  await step('load', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(1500);
    check('load the duplicate; timeline renders', (await page.getByTestId('beat-payoff-phone').count()) === 1, projectId);
  });

  await step('drop zone and order', async () => {
    const zone = page.getByTestId('asset-drop-zone');
    const lines = (await zone.innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
    await page.getByTestId('assets-panel').screenshot({ path: path.join(OUT, 'assets-panel.png') });
    check('drop zone reads on two lines', lines.length === 2 && lines[0] === 'Drop media' && lines[1] === 'or browse', JSON.stringify(lines));
    const videos = await tileIds(page, 'video');
    const avatars = await tileIds(page, 'avatar');
    check('newest video first', videos[0] === 'asset-zlz0v9ns', videos.join(', '));
    check('same-time imports: later-added first', avatars.join(',') === 'avatar-plush-sunglasses,avatar-plush-cap,avatar-nomos,avatar-jollybot', avatars.join(', '));
  });

  await step('categories fold and remember', async () => {
    await page.getByTestId('asset-group-toggle-avatar').click();
    const folded = (await page.getByTestId('asset-group-avatar').getAttribute('data-collapsed')) === 'true' && (await tileIds(page, 'avatar')).length === 0;
    await page.getByTestId('assets-panel').screenshot({ path: path.join(OUT, 'avatars-folded.png') });
    await page.reload();
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1000);
    const remembered = (await page.getByTestId('asset-group-avatar').getAttribute('data-collapsed')) === 'true';
    await page.getByTestId('asset-group-toggle-avatar').click();
    const reopened = (await tileIds(page, 'avatar')).length === 4;
    check('a category folds, stays folded after reload, and opens again', folded && remembered && reopened, `folded ${folded} · remembered ${remembered} · reopened ${reopened}`);
  });

  await step('drag a video onto the stage', async () => {
    await goTo(page, 250);
    const before = beatIn(await view(page), 'agents-scene').plate;
    const target = await center(page.getByTestId('stage'));
    const label = await drag(page, page.getByTestId('asset-plate-plush-duo'), target.x, target.y, async () => {
      await shot(page, 'stage-drop-overlay.png');
      return (await page.getByTestId('stage-drop-overlay').count()) ? await page.getByTestId('stage-drop-overlay').innerText() : '(no overlay)';
    });
    check('the stage shows “Drop to replace scene plate” while dragging', label.trim() === 'Drop to replace scene plate', label.trim());
    const after = beatIn(await view(page), 'agents-scene');
    const toast = await page.locator('[data-sonner-toast]').filter({ hasText: 'Scene plate updated' }).count();
    check('dropping replaces the scene plate (trim kept) with a toast', after.plate === 'plate-plush-duo' && after.plateTrimInFrame === 24 && toast > 0, `${before} → ${after.plate}, trim ${after.plateTrimInFrame}, toast ${toast}`);
    await waitSaved(page);
    await page.keyboard.press('Meta+z');
    await waitSaved(page);
    const saved = (JSON.parse(readFileSync(projectFile, 'utf8')) as StoreView).beats.find((b) => b.id === 'agents-scene')!;
    check('⌘Z puts the old plate back (and saves it)', beatIn(await view(page), 'agents-scene').plate === before && saved.plate === before, `${saved.plate}`);
  });

  await step('drag an image onto a phone beat in the timeline', async () => {
    const block = page.getByTestId('beat-payoff-phone');
    const target = await center(block);
    const badge = await drag(page, page.getByTestId('asset-space-ski-weekend-after'), target.x, target.y, async () => {
      await page.getByTestId('panel-timeline').screenshot({ path: path.join(OUT, 'timeline-drop-badge.png') }).catch(() => shot(page, 'timeline-drop-badge.png'));
      return block.getAttribute('data-drop');
    });
    check('the beat shows a “Set screen” badge while hovered', badge === 'Set screen', String(badge));
    const v = await view(page);
    const phone = beatIn(v, 'payoff-phone');
    const r = v.ranges['payoff-phone'];
    check(
      'dropping sets the phone screen, selects the beat and jumps to it',
      phone.screen?.[0].asset === 'space-ski-weekend-after' && v.selection.beatId === 'payoff-phone' && v.frame >= r.start && v.frame < r.end,
      `screen[0] ${phone.screen?.[0].asset} · selected ${v.selection.beatId} · frame ${v.frame} in ${r.start}–${r.end}`,
    );
    await waitSaved(page);
  });

  await step('one-click Use', async () => {
    const tile = page.getByTestId('asset-plate-hamster-dog');
    await tile.hover();
    const button = page.getByTestId('asset-use-plate-hamster-dog');
    const text = await button.innerText();
    await button.click();
    await page.waitForTimeout(300);
    const plate = beatIn(await view(page), 'agents-scene').plate;
    check('hovering a video shows “Replace”; clicking it swaps the scene plate', text === 'Replace' && plate === 'plate-hamster-dog', `“${text}” → ${plate}`);
    await waitSaved(page);
  });

  await step('drop a file from Finder onto a timeline beat', async () => {
    await page.getByTestId('asset-group-toggle-image').click();
    const foldedFirst = (await tileIds(page, 'image')).length === 0;
    const badge = await page.evaluate(async (name) => {
      const c = document.createElement('canvas');
      c.width = 90;
      c.height = 196;
      const g = c.getContext('2d')!;
      g.fillStyle = '#ff2d87';
      g.fillRect(0, 0, 90, 196);
      g.fillStyle = '#ffffff';
      g.fillRect(10, 10, 70, 30);
      const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], `${name}.png`, { type: 'image/png' }));
      const el = document.querySelector('[data-testid="beat-request-phone"]')!;
      const r = el.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
      el.dispatchEvent(new DragEvent('dragenter', init));
      el.dispatchEvent(new DragEvent('dragover', init));
      await new Promise((res) => setTimeout(res, 80));
      const label = el.getAttribute('data-drop');
      el.dispatchEvent(new DragEvent('drop', init));
      return label;
    }, UPLOAD_NAME);
    let uploaded: StoreView['assets'][number] | undefined;
    for (let i = 0; i < 40 && !uploaded; i++) {
      await page.waitForTimeout(250);
      uploaded = (await view(page)).assets.find((a) => a.path.includes(UPLOAD_NAME));
    }
    await page.waitForTimeout(400);
    const v = await view(page);
    const images = await tileIds(page, 'image');
    await page.getByTestId('assets-panel').screenshot({ path: path.join(OUT, 'finder-drop-newest.png') });
    check('a Finder file over a phone beat shows “Set screen”', badge === 'Set screen', String(badge));
    check('it uploads and becomes that beat’s screen', !!uploaded && beatIn(v, 'request-phone').screen?.[0].asset === uploaded.id, uploaded ? `${uploaded.id} (${uploaded.path})` : 'no upload');
    check('the folded Images category opens and the new image sits top-left', foldedFirst && !!uploaded && images[0] === uploaded.id, images.slice(0, 3).join(', '));
    await waitSaved(page);
  });

  await step('collapsed rail is one icon', async () => {
    await page.getByTestId('collapse-assets').click();
    await page.waitForTimeout(500);
    const rail = page.getByTestId('assets-rail');
    const buttons = await rail.locator('button').count();
    const text = (await rail.innerText()).trim();
    await page.screenshot({ path: path.join(OUT, 'rail.png'), clip: { x: 0, y: 0, width: 220, height: 300 } });
    check('collapsed rail holds a single icon button and no text', buttons === 1 && text === '', `${buttons} button(s), text “${text}”`);
    await page.getByTestId('expand-assets').click();
    await page.waitForTimeout(500);
  });

  await step('no colored left stripes', async () => {
    await page.getByTestId('beat-agents-scene').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(800);
    const rows = await page.locator('[data-testid^="line-row-"]').count();
    const stripes = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid=editor] *')) {
        if (el.closest('.muse-composition')) continue;
        const cs = getComputedStyle(el);
        const l = parseFloat(cs.borderLeftWidth);
        if (cs.borderLeftStyle === 'none' || l < 2) continue;
        if (l > parseFloat(cs.borderRightWidth) || cs.borderLeftColor !== cs.borderRightColor) bad.push(el.dataset.testid ?? String(el.className).slice(0, 60));
      }
      return bad;
    });
    await shot(page, 'dialogue-rows.png');
    check('dialogue rows and cue bars have no colored left-edge stripe', rows > 0 && stripes.length === 0, `${rows} dialogue rows · offenders: ${stripes.slice(0, 5).join(' | ') || 'none'}`);
  });

  await step('3D Studio Phone', async () => {
    await page.getByTestId('beat-payoff-phone').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(600);
    const pickDevice = async (name: string) => {
      await page.getByRole('combobox', { name: 'Device' }).click();
      await page.getByRole('option', { name }).click();
      await page.waitForTimeout(400);
    };
    await pickDevice('2D Placeholder');
    let device = beatIn(await view(page), 'payoff-phone').device;
    const swatchesIn2d = await page.getByTestId('finish-silver').count();
    await pickDevice('3D Studio Phone (WebGL)');
    const was2d = device?.kind === 'placeholder' && swatchesIn2d === 0;
    device = beatIn(await view(page), 'payoff-phone').device;
    check('Device switches 2D Placeholder ↔ 3D Studio Phone (finish only shows for 3D)', was2d && device?.kind === 'webgl3d' && device.finish === 'natural-titanium' && (await page.getByTestId('finish-silver').count()) === 1, JSON.stringify(device));
    await page.getByTestId('finish-black-titanium').click();
    await page.waitForTimeout(300);
    device = beatIn(await view(page), 'payoff-phone').device;
    const checked = await page.getByTestId('finish-black-titanium').getAttribute('aria-checked');
    check('a finish swatch sets the finish', device?.finish === 'black-titanium' && checked === 'true', JSON.stringify(device));
    await page.getByRole('button', { name: 'Advanced' }).click();
    const yaw = page.getByRole('textbox', { name: 'Yaw (degrees)' });
    await yaw.click();
    await yaw.fill('-30');
    await yaw.press('Enter');
    await page.waitForTimeout(300);
    device = beatIn(await view(page), 'payoff-phone').device;
    const fields = await page.getByTestId('phone-3d-turn').locator('input').count();
    check('Entrance rotation shows Yaw/Pitch/Roll/Hold float and saves', fields === 4 && (device?.turn as { yawStartDeg?: number } | undefined)?.yawStartDeg === -30, JSON.stringify(device));
    await page.getByTestId('inspector').screenshot({ path: path.join(OUT, 'phone-3d-inspector.png') }).catch(() => undefined);
    pageErrors.length = 0;
    const r = (await view(page)).ranges['payoff-phone'];
    await goTo(page, r.start + 60);
    await page.waitForTimeout(2500);
    const canvases = await page.getByTestId('stage').locator('canvas').count();
    await shot(page, 'phone-3d-stage.png');
    check('the 3D phone renders on the stage without errors', pageErrors.length === 0, `${canvases} canvas(es) · ${pageErrors.slice(0, 2).join(' | ') || 'no page errors'}`);
    await waitSaved(page);
  });

  await step('punch in', async () => {
    const toggle = page.getByRole('switch', { name: 'Punch in' });
    await toggle.click();
    await page.waitForTimeout(300);
    const on = beatIn(await view(page), 'payoff-phone') as { punchIn?: Record<string, unknown> };
    const grid = await page.getByTestId('punch-in').locator('input').count();
    check('Punch in on sets the default move and shows Start/Duration/Zoom/Focus Y', grid === 4 && JSON.stringify(on.punchIn) === JSON.stringify({ startFrame: 60, durationFrames: 18, scale: 1.48, focusY: 0.23, easing: 'easeInOutCubic' }), JSON.stringify(on.punchIn));
    for (const [name, value] of [['Punch in zoom', '1.6'], ['Punch in focus Y', '30']] as const) {
      const input = page.getByRole('textbox', { name });
      await input.click();
      await input.fill(value);
      await input.press('Enter');
    }
    await page.waitForTimeout(300);
    const edited = (beatIn(await view(page), 'payoff-phone') as { punchIn?: { scale: number; focusY: number } }).punchIn;
    await page.getByTestId('inspector').screenshot({ path: path.join(OUT, 'punch-in.png') }).catch(() => undefined);
    check('Zoom and Focus Y edit the move (Focus Y in %)', edited?.scale === 1.6 && edited.focusY === 0.3, JSON.stringify(edited));
    await toggle.click();
    await page.waitForTimeout(300);
    const off = beatIn(await view(page), 'payoff-phone') as { punchIn?: unknown };
    check('Punch in off removes it', off.punchIn === undefined && (await page.getByTestId('punch-in').count()) === 0);
    await waitSaved(page);
  });

  await step('space picker', async () => {
    await page.getByTestId('add-screen').click();
    await page.getByRole('menuitem', { name: 'Shared space' }).click();
    await page.waitForTimeout(300);
    const added = beatIn(await view(page), 'payoff-phone').screen?.find((s) => s.kind === 'space') as { space?: string; animate?: boolean } | undefined;
    check('a new Shared space screen defaults to Family hub, animated', added?.space === 'family-hub' && added.animate === true, JSON.stringify(added));
    await page.getByRole('combobox', { name: 'Space' }).click();
    const options = await page.getByRole('option').allInnerTexts();
    await page.getByRole('option', { name: 'Field Notebook' }).click();
    await page.waitForTimeout(300);
    const picked = beatIn(await view(page), 'payoff-phone').screen?.find((s) => s.kind === 'space') as { space?: string } | undefined;
    await page.getByTestId('screens').screenshot({ path: path.join(OUT, 'space-picker.png') }).catch(() => undefined);
    check('the Space picker offers Family hub / Field Notebook and switches it', options.join('|') === 'Family hub|Field Notebook' && picked?.space === 'field-notebook', `${options.join(' / ')} → ${picked?.space}`);
    await waitSaved(page);
  });

  await step('picks up outside edits on focus', async () => {
    await waitSaved(page);
    const frameBefore = (await view(page)).frame;
    const onDisk = JSON.parse(readFileSync(projectFile, 'utf8')) as { revision: number; beats: { type: string; text?: string }[] };
    onDisk.beats.find((b) => b.type === 'card')!.text = 'Edited by a script';
    writeFileSync(projectFile, JSON.stringify(onDisk, null, 2));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(1200);
    const v = await view(page);
    const card = v.beats.find((b) => b.type === 'card') as { text?: string } | undefined;
    await page.waitForTimeout(2000);
    const after = JSON.parse(readFileSync(projectFile, 'utf8')) as { revision: number; beats: { type: string; text?: string }[] };
    check(
      'a script’s edit to the file shows up on focus, the playhead stays, and nothing is saved over it',
      card?.text === 'Edited by a script' && v.frame === frameBefore && after.revision === onDisk.revision && after.beats.find((b) => b.type === 'card')!.text === 'Edited by a script',
      `card “${card?.text}” · frame ${frameBefore}→${v.frame} · revision ${onDisk.revision}→${after.revision}`,
    );
  });

  const notDefined = [...pageErrors, ...consoleErrors].filter((e) => /is not defined/.test(e));
  check('no “… is not defined” errors (dropLabel, PhoneDevice)', notDefined.length === 0, notDefined.slice(0, 2).join(' | '));
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  await step('motion blur goes into the render request', async () => {
    const specs: { motionBlur?: unknown }[] = [];
    await page.route('**/api/render**', (route) => {
      if (route.request().method() === 'POST') specs.push(route.request().postDataJSON() as { motionBlur?: unknown });
      return route.abort();
    });
    await page.getByTestId('open-export').click();
    await page.getByTestId('export-panel').waitFor({ timeout: 5000 });
    const blur = page.getByTestId('export-motion-blur');
    const defaultOn = (await blur.getAttribute('aria-checked')) === 'true';
    await page.getByTestId('export-panel').screenshot({ path: path.join(OUT, 'export-motion-blur.png') }).catch(() => undefined);
    await page.getByTestId('render').click();
    await page.waitForTimeout(800);
    await blur.click();
    await page.getByTestId('render').click();
    await page.waitForTimeout(800);
    check(
      'Motion blur is on by default and is sent with the render (180°, 7 samples); off sends enabled: false',
      defaultOn && JSON.stringify(specs[0]?.motionBlur) === JSON.stringify({ enabled: true, samples: 7, shutterAngle: 180 }) && JSON.stringify(specs[1]?.motionBlur) === JSON.stringify({ enabled: false, samples: 7, shutterAngle: 180 }),
      specs.map((s) => JSON.stringify(s.motionBlur)).join(' then '),
    );
    await page.keyboard.press('Escape');
  });
} finally {
  await browser?.close();
  await vite.close();
  api.close();
  rmSync(cacheDir, { recursive: true, force: true });
  if (existsSync(projectFile)) rmSync(projectFile);
  rmSync(path.join(repoRoot, 'projects', 'versions', projectId), { recursive: true, force: true });
  const imagesDir = path.join(repoRoot, 'assets', 'images');
  for (const f of existsSync(imagesDir) ? readdirSync(imagesDir) : []) if (f.startsWith(`${UPLOAD_NAME}-`)) rmSync(path.join(imagesDir, f));
}

check('fixture untouched', readFileSync(fixturePath, 'utf8') === fixtureBefore);
check('duplicate and upload deleted', !existsSync(projectFile) && !readdirSync(path.join(repoRoot, 'assets', 'images')).some((f) => f.startsWith(UPLOAD_NAME)));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
