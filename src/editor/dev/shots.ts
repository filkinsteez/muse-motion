// Dev-only: editor screenshots for review.
//   EDITOR_URL=http://127.0.0.1:5210 PROJECT_ID=<duplicate> OUT=/tmp/x npx tsx src/editor/dev/shots.ts [main|all]
// Always point it at a throwaway duplicate project, never the fixture.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';

const BASE = process.env.EDITOR_URL ?? 'http://127.0.0.1:5210';
const PROJECT_ID = process.env.PROJECT_ID ?? 'editor-test';
const OUT = process.env.OUT ?? '/tmp/muse-editor-shots';
const MODE = process.argv[2] ?? 'main';
if (PROJECT_ID === 'parents-school-pickup') throw new Error('Refusing to run against the shared fixture');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`console: ${m.text()}`);
});

async function shot(name: string, target: Page | Locator = page): Promise<void> {
  const file = path.join(OUT, `${name}.png`);
  await target.screenshot({ path: file });
  console.log(file);
}

async function format(id: '9:16' | '16:9' | '4:5'): Promise<void> {
  await page.getByRole('radio', { name: id, exact: true }).first().click();
  await page.waitForTimeout(900);
}

async function selectBeat(id: string, at = 0.5): Promise<void> {
  const el = page.getByTestId(`beat-${id}`);
  const box = await el.boundingBox();
  if (!box) throw new Error(`beat ${id} not visible`);
  await page.mouse.click(box.x + Math.max(4, box.width * at), box.y + box.height / 2);
  await page.waitForTimeout(900);
}

await page.goto(`${BASE}/?project=${PROJECT_ID}`);
await page.getByTestId('editor').waitFor({ timeout: 20000 });
await page.waitForTimeout(2500);

await format('9:16');
await selectBeat('agents-scene', 0.62);
await shot('main-9x16');
await format('16:9');
await shot('main-16x9');
await format('9:16');

if (MODE === 'all') {
  await shot('assets', page.getByTestId('assets-panel'));
  await selectBeat('request-phone', 0.6);
  await shot('inspector-phone', page.getByTestId('inspector'));
  await selectBeat('agents-scene', 0.62);
  await shot('inspector-scene', page.getByTestId('inspector'));
  await shot('timeline', page.getByTestId('timeline'));
  await page.getByTestId('open-export').click();
  await page.getByTestId('export-panel').waitFor();
  await page.waitForTimeout(400);
  await shot('export-open');
  await page.keyboard.press('Escape');
}

if (errors.length) console.log(`page errors:\n  ${errors.slice(0, 8).join('\n  ')}`);
await browser.close();
