// Dev-only end-to-end check and screenshots of the editor:
//   npx tsx src/editor/dev/verify.ts        (OUT=/tmp/muse-editor-verify, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports, works on a throwaway duplicate of the fixture, and deletes it
// (and its versions) afterwards. Never touches the fixture or other projects.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';

const OUT = process.env.OUT ?? '/tmp/muse-editor-verify';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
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

interface Line {
  id: string;
  text: string;
  inFrame: number;
}
interface ProjectFile {
  revision: number;
  conversations: { id: string; lines: Line[] }[];
}

// ---------- servers + throwaway project ----------

const app = createApp({ repoRoot, logRequests: false });
const apiPort = await findFreePort();
const api = serve({ fetch: app.fetch, port: apiPort, hostname: '127.0.0.1' });
process.env.MUSE_API_PORT = String(apiPort);
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-editor-verify-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixturePath = path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json');
const fixtureBefore = readFileSync(fixturePath, 'utf8');
const readProject = (): ProjectFile => JSON.parse(readFileSync(projectFile, 'utf8')) as ProjectFile;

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
  await page.waitForTimeout(900);
}

async function selectBeat(page: Page, beatId: string): Promise<void> {
  const block = page.getByTestId(`beat-${beatId}`);
  const box = await block.boundingBox();
  if (!box) throw new Error(`no beat block ${beatId}`);
  await page.mouse.click(box.x + 6, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

let browser: Browser | undefined;
const errors: string[] = [];
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: !process.env.HEADED });
  const context = await browser.newContext({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`console: ${m.text()}`);
  });

  await step('load the duplicate', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(1500);
    // test ids and labels of controls this pass removed
    const removedIds = [
      'layer-background',
      'layer-phone',
      'layer-bubbles',
      'overlay-safeArea',
      'overlay-characterZones',
      'overlay-bubbleBoxes',
      'overlay-phoneScreen',
      'overlay-phone-screen',
      'tab-assets',
      'tab-warnings',
      'tab-export',
      'tab-beat',
      'tab-dialogue',
      'tab-cast',
      'tab-project',
      'undo',
      'redo',
    ];
    const visible: string[] = [];
    for (const id of removedIds) if (await page.getByTestId(id).count()) visible.push(id);
    for (const label of ['Import as', 'Fit', '50%', '100%']) if (await page.getByText(label, { exact: true }).count()) visible.push(label);
    check('load the duplicate; removed controls are gone', visible.length === 0, visible.length ? `still visible: ${visible.join(', ')}` : projectId);
  });

  await step('scene beat, 9:16', async () => {
    await selectBeat(page, 'agents-scene');
    await goTo(page, 96 + 103 + 14);
    await shot(page, 'after-scene-9x16.png');
    const rows = await page.locator('[data-testid^=line-row-]').count();
    check('scene beat shows its plate slot and dialogue inline', (await page.getByTestId('plate-slot').count()) === 1 && rows === 3, `${rows} lines`);
  });

  await step('16:9', async () => {
    await page.getByRole('radio', { name: '16:9' }).click();
    await page.waitForTimeout(1200);
    await shot(page, 'after-scene-16x9.png');
    check('16:9 preview', (await page.getByTestId('stage').boundingBox())!.width > (await page.getByTestId('stage').boundingBox())!.height);
    await page.getByRole('radio', { name: '9:16' }).click();
    await page.waitForTimeout(600);
  });

  await step('phone beat', async () => {
    await selectBeat(page, 'request-phone');
    await goTo(page, 40);
    await shot(page, 'after-phone-9x16.png');
    check('phone beat shows its screens', (await page.locator('[data-testid^=screen-]').count()) > 0);
  });

  await step('guides menu', async () => {
    await page.getByTestId('guides').click();
    const items = await page.getByRole('menuitemcheckbox').allInnerTexts();
    const radios = await page.getByRole('menuitemradio').allInnerTexts();
    await shot(page, 'after-guides-menu.png');
    check('guides: safe area, zones, platform UI only', items.join('|') === 'Safe area|Character zones' && radios.join('|') === 'None|Reels|TikTok', `${items.join(', ')} · ${radios.join(', ')}`);
    await page.getByRole('menuitemradio', { name: 'Reels' }).click();
    await page.waitForTimeout(600);
    check('Reels UI drawn over the 9:16 preview', (await page.getByTestId('platform-overlay').count()) === 1);
    await shot(page, 'after-reels-9x16.png');
    await page.getByTestId('guides').click();
    await page.getByRole('menuitemradio', { name: 'None' }).click();
    await page.getByRole('menu').waitFor({ state: 'detached' });
  });

  await step('export popover', async () => {
    await page.getByTestId('open-export').click();
    await page.getByTestId('export-panel').waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await shot(page, 'after-export.png');
    const switches = await page.getByTestId('export-panel').getByRole('switch').count();
    check('export: formats + layers and motion blur switches + render', switches === 2 && (await page.getByTestId('render').innerText()).startsWith('Render 1 video'));
    await page.keyboard.press('Escape');
  });

  await step('retime a line, edit its text, undo', async () => {
    await selectBeat(page, 'agents-scene');
    const inField = page.getByTestId('line-in-1');
    await inField.click();
    await inField.fill('2.5');
    await inField.press('Enter');
    await waitSaved(page);
    const after = readProject().conversations.find((c) => c.id === 'pickup')!.lines[1];
    check('typing 2.5 in In stores 60 frames and autosaves', after.inFrame === 60, `inFrame=${after.inFrame}`);
    const text = page.getByTestId('line-text-1');
    await text.click();
    await text.fill('Yes, Dan can cover it.');
    await page.mouse.click(5, 300);
    await waitSaved(page);
    check('text edit saved', readProject().conversations.find((c) => c.id === 'pickup')!.lines[1].text === 'Yes, Dan can cover it.');
    await page.keyboard.press(`${MOD}+z`);
    await waitSaved(page);
    check('⌘Z undoes the text edit', readProject().conversations.find((c) => c.id === 'pickup')!.lines[1].text === 'Yes, Dan can do it.');
  });

  await step('beat context menu', async () => {
    await page.getByTestId('beat-agents-scene').click({ button: 'right', position: { x: 10, y: 10 } });
    const items = await page.getByRole('menuitem').allInnerTexts();
    check('right-click a beat: Disable, Duplicate, Delete', items.length === 3 && items[0] === 'Disable', items.join(' | ').replace(/\n/g, ' '));
    await page.keyboard.press('Escape');
  });

  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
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
