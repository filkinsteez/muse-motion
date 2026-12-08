// Dev-only Playwright check of clip framing (X/Y/Scale %), punch in (Cut and Zoom, timeline marker and bar) and
// razor splits (⌘K, scissor button, menu), including a pixel check that a split plays exactly like the original:
//   npx tsx src/editor/dev/framing-e2e.ts        (OUT=/tmp/muse-framing-e2e, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports, edits a throwaway duplicate of the fixture and deletes it afterwards.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';
import { DEFAULT_PHONE_RESTS } from '../../engine/defaults';

/** 100% phone scale in 9:16: the format's default phone height. */
const BASE = DEFAULT_PHONE_RESTS['9x16'].height;
const pct = (height: number) => String(Math.round((height / BASE) * 100));

const OUT = process.env.OUT ?? '/tmp/muse-framing-e2e';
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
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-framing-e2e-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-framing-e2e-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixturePath = path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json');
const fixtureBefore = readFileSync(fixturePath, 'utf8');

type Rest = { cx: number; cy: number; height: number };
type Punch = { startFrame: number; durationFrames: number; scale: number };
type AnyBeat = {
  id: string;
  type: string;
  durationFrames: number;
  layout: Record<string, Rest>;
  plateLayout: Record<string, { scale: number }>;
  punchIn?: Punch;
  entrance: { direction: string };
  screenStartFrame: number;
  screen: { kind: string; atFrame: number }[];
};
interface View {
  frame: number;
  selection: { beatId?: string };
  ids: string[];
  beat: (id: string) => AnyBeat;
  range: (id: string) => { start: number; end: number };
}

const view = async (page: Page): Promise<View> => {
  const s = await page.evaluate(
    async ([storeUrl, actionsUrl]) => {
      const store = (await import(/* @vite-ignore */ storeUrl)) as { getState: () => { frame: number; selection: { beatId?: string }; project: { beats: unknown[] } } };
      const actions = (await import(/* @vite-ignore */ actionsUrl)) as { getTimeline: (p: unknown) => { beats: { beat: { id: string }; start: number; end: number }[] } };
      const st = store.getState();
      const ranges = Object.fromEntries(actions.getTimeline(st.project).beats.map((rb) => [rb.beat.id, { start: rb.start, end: rb.end }]));
      return JSON.parse(JSON.stringify({ frame: st.frame, selection: st.selection, beats: st.project.beats, ranges })) as {
        frame: number;
        selection: { beatId?: string };
        beats: AnyBeat[];
        ranges: Record<string, { start: number; end: number }>;
      };
    },
    ['/src/editor/store.ts', '/src/editor/actions.ts'],
  );
  return { frame: s.frame, selection: s.selection, ids: s.beats.map((b) => b.id), beat: (id) => s.beats.find((b) => b.id === id)!, range: (id) => s.ranges[id] };
};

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

async function typeInto(page: Page, name: string, value: string): Promise<void> {
  const input = page.getByRole('textbox', { name, exact: true });
  await input.click();
  await input.fill(value);
  await input.press('Enter');
  await page.waitForTimeout(300);
}

async function dragBy(page: Page, testId: string, dx: number): Promise<void> {
  const b = (await page.getByTestId(testId).boundingBox())!;
  const x = b.x + Math.min(6, b.width / 2);
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 6 });
  await page.mouse.move(x + dx, y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

/** Share of pixels that differ visibly between two PNG screenshots (decoded by the browser, no extra packages). */
const diffRatio = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async ([a64, b64]) => {
      const [ia, ib] = await Promise.all([a64, b64].map(async (s) => createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob())));
      if (ia.width !== ib.width || ia.height !== ib.height) return 1;
      const c = new OffscreenCanvas(ia.width, ia.height);
      const g = c.getContext('2d')!;
      g.drawImage(ia, 0, 0);
      const da = g.getImageData(0, 0, ia.width, ia.height).data;
      g.clearRect(0, 0, ia.width, ia.height);
      g.drawImage(ib, 0, 0);
      const db = g.getImageData(0, 0, ib.width, ib.height).data;
      let diff = 0;
      for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) diff++;
      return diff / (da.length / 4);
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );

let browser: Browser | undefined;
let splitId: string | undefined;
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
  const stageShot = () => page.getByTestId('stage').screenshot();

  await step('load', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(1200);
    check('load the duplicate', true, projectId);
  });

  await step('framing and cut punch-in up top', async () => {
    await page.getByTestId('beat-request-phone').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(500);
    // the fixture changes as Eric works, so put this copy's punch in into a known state: a cut at frame 64
    if (!(await view(page)).beat('request-phone').punchIn) await page.getByRole('switch', { name: 'Punch in' }).click();
    await page.getByRole('radio', { name: 'Cut', exact: true }).click();
    await typeInto(page, 'Punch in start', '64f');
    await waitSaved(page);
    const v = await view(page);
    const rp = v.beat('request-phone');
    const advancedOpen = await page.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded');
    const scale = await page.getByRole('textbox', { name: 'Phone scale', exact: true }).inputValue();
    const slider = await page.getByTestId('phone-framing').getByRole('slider').count();
    const fields = await page.getByTestId('punch-in').locator('input').count();
    const cutAt = await page.getByTestId('punch-in').getByText('Cut at').count();
    await page.getByTestId('inspector').screenshot({ path: path.join(OUT, 'inspector-request-phone.png') }).catch(() => undefined);
    check(
      'Framing shows X / Y / Scale % (with a slider) and Punch in shows Cut at / Zoom / Focus, Advanced closed',
      advancedOpen === 'false' && scale === pct(rp.layout['9x16'].height) && slider === 1 && fields === 4 && cutAt === 1 && rp.punchIn?.durationFrames === 0,
      `scale ${scale}% · ${fields} punch-in fields · punch ${JSON.stringify(rp.punchIn)}`,
    );
  });

  await step('cut marker in the timeline', async () => {
    const block = (await page.getByTestId('beat-request-phone').boundingBox())!;
    const ppf = (block.width + 1) / (await view(page)).beat('request-phone').durationFrames;
    const marker = page.getByTestId('punch-in-request-phone');
    const m = (await marker.boundingBox())!;
    const mode = await marker.getAttribute('data-mode');
    const label = (await marker.innerText()).trim();
    await page.getByTestId('timeline').screenshot({ path: path.join(OUT, 'timeline-cut-marker.png') });
    check('a cut punch-in shows as a “Cut · %” marker at its frame', mode === 'cut' && /^Cut · \d+%$/.test(label) && Math.abs(m.x + 1 - (block.x + 64 * ppf)) <= 2, `“${label}” at ${Math.round(m.x + 1 - block.x)} px (expected ${Math.round(64 * ppf)})`);
    await dragBy(page, 'punch-in-request-phone', 10 * ppf);
    const moved = (await view(page)).beat('request-phone').punchIn!;
    check('dragging the marker moves the cut', moved.startFrame === 74 && moved.durationFrames === 0, JSON.stringify(moved));
    await page.keyboard.press('Meta+z');
    await waitSaved(page);
    check('⌘Z puts the cut back', (await view(page)).beat('request-phone').punchIn!.startFrame === 64);
  });

  await step('zoom style', async () => {
    await page.getByRole('radio', { name: 'Zoom', exact: true }).click();
    await page.waitForTimeout(300);
    const p = (await view(page)).beat('request-phone').punchIn!;
    const mode = await page.getByTestId('punch-in-request-phone').getAttribute('data-mode');
    const handles = await page.getByTestId('punch-in-request-phone-out').count();
    check('Zoom turns it back into an animated zoom bar with handles', p.durationFrames === 18 && mode === 'zoom' && handles === 1, JSON.stringify(p));
    await page.keyboard.press('Meta+z');
    await waitSaved(page);
    check('⌘Z returns to Cut', (await view(page)).beat('request-phone').punchIn!.durationFrames === 0);
  });

  await step('phone scale', async () => {
    await page.getByTestId('beat-payoff-phone').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(500);
    const before = (await view(page)).beat('payoff-phone').layout['9x16'].height;
    const shown = await page.getByRole('textbox', { name: 'Phone scale', exact: true }).inputValue();
    await typeInto(page, 'Phone scale', '300');
    const h300 = (await view(page)).beat('payoff-phone').layout['9x16'].height;
    await shot(page, 'phone-scale-300.png');
    await typeInto(page, 'Phone scale', '30');
    const h30 = (await view(page)).beat('payoff-phone').layout['9x16'].height;
    await typeInto(page, 'Phone scale', '400');
    const clamped = (await view(page)).beat('payoff-phone').layout['9x16'].height;
    check(
      'Scale % reads the close-up and sets 30%–300% of the default phone height',
      shown === pct(before) && h300 === Math.round(BASE * 3) && h30 === Math.round(BASE * 0.3) && clamped === Math.round(BASE * 3),
      `default ${BASE} px · shown ${shown}% · 300% → ${h300} · 30% → ${h30} · 400% → ${clamped}`,
    );
    for (let i = 0; i < 3; i++) await page.keyboard.press('Meta+z');
    await waitSaved(page);
    check('⌘Z restores the close-up', (await view(page)).beat('payoff-phone').layout['9x16'].height === before);
  });

  await step('plate scale', async () => {
    await page.getByTestId('beat-agents-scene').click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(500);
    const framing = await page.getByTestId('plate-framing').count();
    await typeInto(page, 'Plate scale', '150');
    const scale = (await view(page)).beat('agents-scene').plateLayout['9x16']?.scale;
    await page.getByTestId('inspector').screenshot({ path: path.join(OUT, 'inspector-scene.png') }).catch(() => undefined);
    check('the scene has the same X / Y / Scale % framing up top', framing === 1 && scale === 1.5, `scale ${scale}`);
    await page.keyboard.press('Meta+z');
    await waitSaved(page);
  });

  await step('split at playhead', async () => {
    const v0 = await view(page);
    const rp = v0.range('request-phone');
    // cut after the punch-in so the second clip has to start zoomed, and check a frame a little later too
    const at = rp.end - 10;
    const later = at + 6;
    await goTo(page, rp.end);
    const atEdge = await page.getByTestId('split-at-playhead').isDisabled();
    await goTo(page, at);
    const inside = await page.getByTestId('split-at-playhead').isEnabled();
    check('the scissor button only works strictly inside a clip', atEdge && inside, `at frame ${rp.end} (a clip edge) disabled ${atEdge} · at ${at} enabled ${inside}`);

    await page.getByTestId('beat-request-phone').click({ button: 'right', position: { x: 20, y: 30 } });
    const menuItem = page.getByTestId('split-beat');
    const menuEnabled = (await menuItem.getAttribute('data-disabled')) === null;
    await page.keyboard.press('Escape');
    check('right-click offers Split at playhead', menuEnabled && (await menuItem.count()) <= 1);

    await goTo(page, at);
    const before = await view(page);
    const aAt = await stageShot();
    await goTo(page, later);
    const aLater = await stageShot();
    await goTo(page, at);
    await page.keyboard.press('Meta+k');
    await page.waitForTimeout(800);
    const v = await view(page);
    const second = v.ids[v.ids.indexOf('request-phone') + 1];
    splitId = second;
    const c1 = v.beat('request-phone');
    const c2 = v.beat(second);
    const cut = at - rp.start;
    check(
      '⌘K cuts the phone in two and selects the second clip',
      v.ids.length === before.ids.length + 1 && c1.durationFrames === cut && c2.durationFrames === before.beat('request-phone').durationFrames - cut && v.selection.beatId === second && v.frame === at,
      `${c1.durationFrames} + ${c2.durationFrames} frames · selected ${v.selection.beatId === second ? 'clip 2' : v.selection.beatId}`,
    );
    check(
      'clip 2 carries straight on: no entrance, screen clock shifted, zoom held',
      c2.entrance.direction === 'none' && c2.screenStartFrame === before.beat('request-phone').screenStartFrame - cut && c2.punchIn?.startFrame === 0 && c2.punchIn.durationFrames === 0 && c1.punchIn?.startFrame === 64,
      `entrance ${c2.entrance.direction} · screenStartFrame ${c2.screenStartFrame} · punch ${JSON.stringify(c2.punchIn)}`,
    );
    const bAt = await stageShot();
    await goTo(page, later);
    const bLater = await stageShot();
    const dAt = await diffRatio(page, aAt, bAt);
    const dLater = await diffRatio(page, aLater, bLater);
    check('the split plays exactly like before (stage pixels at the cut and after)', dAt < 0.002 && dLater < 0.002, `${(dAt * 100).toFixed(3)}% and ${(dLater * 100).toFixed(3)}% of pixels differ`);
    await waitSaved(page);

    await goTo(page, at + 2);
    await page.getByTestId(`beat-${second}`).click({ position: { x: 4, y: 30 } });
    await page.waitForTimeout(400);
    await typeInto(page, 'Phone scale', '150');
    const after = await view(page);
    await shot(page, 'clip2-scaled.png');
    await page.getByTestId('timeline').screenshot({ path: path.join(OUT, 'timeline-split.png') });
    const h150 = Math.round(BASE * 1.5);
    check(
      'clip 2 scales on its own (an instant cut to a closer view)',
      after.beat(second).layout['9x16'].height === h150 && after.beat('request-phone').layout['9x16'].height === before.beat('request-phone').layout['9x16'].height,
      `clip 2 height ${after.beat(second).layout['9x16'].height} · clip 1 ${after.beat('request-phone').layout['9x16'].height}`,
    );
    await waitSaved(page);
    const saved = JSON.parse(readFileSync(projectFile, 'utf8')) as { beats: AnyBeat[] };
    check('the split and the new scale are saved', saved.beats.some((b) => b.id === second && b.layout['9x16'].height === h150));

    await page.keyboard.press('Meta+z');
    await page.keyboard.press('Meta+z');
    await waitSaved(page);
    const undone = await view(page);
    check('⌘Z twice undoes the scale and then the split', undone.ids.length === before.ids.length && undone.beat('request-phone').durationFrames === before.beat('request-phone').durationFrames);
  });

  await step('sticky playhead', async () => {
    const r = (await page.getByTestId('ruler').boundingBox())!;
    const y = r.y + r.height / 2;
    const interrupted = async (interrupt: () => Promise<unknown>) => {
      await page.mouse.move(r.x + 80, y);
      await page.mouse.down();
      await page.mouse.move(r.x + 140, y, { steps: 4 });
      const scrubbed = (await view(page)).frame;
      await interrupt();
      await page.mouse.move(r.x + 320, y, { steps: 4 });
      const held = (await view(page)).frame;
      await page.mouse.up();
      await page.mouse.move(r.x + 420, y + 80, { steps: 4 });
      await page.mouse.move(r.x + 520, y, { steps: 4 });
      return { scrubbed, held, hovered: (await view(page)).frame };
    };
    const lost = await interrupted(() =>
      page.evaluate(() => document.querySelector('[data-testid=ruler]')!.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))),
    );
    const blurred = await interrupted(() => page.evaluate(() => window.dispatchEvent(new Event('blur'))));
    await page.mouse.move(r.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(r.x + 260, y, { steps: 4 });
    await page.mouse.up();
    const before = (await view(page)).frame;
    await page.mouse.move(r.x + 420, y, { steps: 4 });
    const plain = (await view(page)).frame;
    check(
      'the playhead stops following the cursor once a scrub ends or is interrupted (lost capture, window blur)',
      lost.scrubbed > 0 && lost.held === lost.scrubbed && lost.hovered === lost.scrubbed && blurred.held === blurred.scrubbed && blurred.hovered === blurred.scrubbed && plain === before,
      `lost capture ${JSON.stringify(lost)} · blur ${JSON.stringify(blurred)} · after a normal scrub ${before} → ${plain}`,
    );
  });

  check('no page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} finally {
  await browser?.close();
  await vite.close();
  api.close();
  rmSync(cacheDir, { recursive: true, force: true });
  if (existsSync(projectFile)) rmSync(projectFile);
  rmSync(path.join(repoRoot, 'projects', 'versions', projectId), { recursive: true, force: true });
}

function shot(page: Page, name: string) {
  return page.screenshot({ path: path.join(OUT, name) });
}

// Eric may be editing the fixture live meanwhile; this run only ever edits its duplicate.
const fixtureAfter = readFileSync(fixturePath, 'utf8');
check('this run never wrote the fixture', !fixtureAfter.includes(splitId ?? projectId), fixtureAfter === fixtureBefore ? 'unchanged' : 'changed during the run by the live editor, not by this run');
check('duplicate deleted', !existsSync(projectFile));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
