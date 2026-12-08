// Dev-only Playwright check of undo/redo in the editor:
//   npx tsx src/editor/dev/undo-e2e.ts        (OUT=/tmp/muse-undo-e2e, CHANNEL=chrome, HEADED=1)
// Starts its own API and Vite on free ports (nothing long-lived), edits a throwaway duplicate of
// the fixture, and deletes that duplicate afterwards. Never touches the fixture or other projects.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { chromium, type Browser, type Page } from 'playwright';
import { findFreePort, startRenderServer } from '../../../server/render/viteServer';
import { createApp } from '../../../server/routes/index';

const OUT = process.env.OUT ?? '/tmp/muse-undo-e2e';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const TYPING_MS = 120;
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

interface EditorProbe {
  past: number;
  future: number;
  selection: { beatId?: string; conversationId?: string; lineId?: string };
}

/** History/selection summary, read through the same store module instance the editor uses. */
async function probe(page: Page): Promise<EditorProbe> {
  return page.evaluate(async (url) => {
    const store = await import(/* @vite-ignore */ url);
    const s = store.getState() as { past: unknown[]; future: unknown[]; selection: EditorProbe['selection'] };
    return { past: s.past.length, future: s.future.length, selection: s.selection };
  }, '/src/editor/store.ts');
}

async function activeTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'body';
    return el.getAttribute('data-testid') ?? el.closest('[data-testid]')?.getAttribute('data-testid') ?? el.tagName.toLowerCase();
  });
}

/** Shows a conversation in the Dialogue tab through the editor's own action (the picker UI is being restyled). */
async function showConversation(page: Page, conversationId: string): Promise<void> {
  await page.evaluate(async ([url, id]) => {
    const actions = await import(/* @vite-ignore */ url);
    actions.select({ conversationId: id, lineId: undefined });
  }, ['/src/editor/actions.ts', conversationId]);
}

async function blurActive(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** Presses `key` in the focused field until it shows `target` (browser text undo may go a character at a time). */
async function undoTyping(page: Page, field: ReturnType<Page['getByTestId']>, key: string, target: string) {
  let presses = 0;
  let kept = true;
  while ((await field.inputValue()) !== target && presses < 20) {
    await page.keyboard.press(key);
    presses++;
    kept &&= (await activeTestId(page)) === (await field.getAttribute('data-testid'));
  }
  return { presses, kept, value: await field.inputValue() };
}

const lineText = (page: Page, i: number) => page.getByTestId(`line-text-${i}`);
const lineIn = (page: Page, i: number) => page.getByTestId(`line-in-${i}`);

// ---------- servers ----------

const app = createApp({ repoRoot, logRequests: false });
const apiPort = await findFreePort();
const api = serve({ fetch: app.fetch, port: apiPort, hostname: '127.0.0.1' });
process.env.MUSE_API_PORT = String(apiPort);
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-undo-e2e-${process.pid}`);
const vite = await startRenderServer({ repoRoot, cacheDir });

const created = (await (
  await app.request('/api/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'editor-undo-e2e-test', fromId: 'parents-school-pickup' }),
  })
).json()) as { id: string };
const projectId = created.id;
if (!projectId || projectId === 'parents-school-pickup') throw new Error(`Unexpected duplicate id ${projectId}`);
const projectFile = path.join(repoRoot, 'projects', `${projectId}.muse.json`);
const fixtureBefore = readFileSync(path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json'), 'utf8');

let browser: Browser | undefined;
const errors: string[] = [];
try {
  browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: !process.env.HEADED });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`console: ${m.text()}`);
  });

  await step('load duplicate project', async () => {
    await page.goto(`${vite.url}/?project=${projectId}`);
    await page.getByTestId('editor').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    check('load duplicate project', true, `${projectId} · ${await page.title()}`);
  });

  // ---------- 1. dialogue text: typing is one step; blur, ⌘Z restores, ⇧⌘Z re-applies ----------
  let original = '';
  const typed = 'Yes, Dan can cover it.';
  await step('text edit → blur → ⌘Z / ⇧⌘Z', async () => {
    await page.getByTestId('beat-agents-scene').click({ position: { x: 20, y: 10 } });
    await showConversation(page, 'pickup');
    const ta = lineText(page, 1);
    original = await ta.inputValue();
    const before = await probe(page);
    await ta.click();
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.type(typed, { delay: 15 });
    await blurActive(page);
    const afterTyping = await probe(page);
    await page.keyboard.press(`${MOD}+z`);
    const undone = await ta.inputValue();
    const afterUndo = await probe(page);
    await page.keyboard.press(`${MOD}+Shift+z`);
    const redone = await ta.inputValue();
    check(
      'text edit → blur → ⌘Z restores, ⇧⌘Z re-applies (one step)',
      undone === original && redone === typed && afterTyping.past === before.past + 1 && afterUndo.selection.lineId === 'pickup-2',
      `undo → “${undone}”, redo → “${redone}”, history ${before.past} → ${afterTyping.past}, line selected after undo: ${afterUndo.selection.lineId}`,
    );
  });

  // ---------- 2. inside the field, ⌘Z is the browser's text undo until the field's typing is gone ----------
  await step('in-field ⌘Z', async () => {
    const ta = lineText(page, 1);
    await ta.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Extra', { delay: TYPING_MS });
    const native = await undoTyping(page, ta, `${MOD}+z`, typed);
    check(
      'in-field ⌘Z runs the text undo and keeps focus',
      native.value === typed && native.kept,
      `“${typed} Extra” → ${native.presses}× ⌘Z → “${native.value}”, focus kept: ${native.kept}`,
    );
    // no typing of its own left: the next ⌘Z leaves the field and undoes the committed edit
    await page.keyboard.press(`${MOD}+z`);
    const projectUndo = await ta.inputValue();
    const focus = await activeTestId(page);
    await page.keyboard.press(`${MOD}+Shift+z`);
    const projectRedo = await ta.inputValue();
    check(
      'then ⌘Z leaves the field and undoes the committed edit; ⇧⌘Z redoes it',
      projectUndo === original && focus === 'body' && projectRedo === typed,
      `→ “${projectUndo}” (focus ${focus}) → ⇧⌘Z “${projectRedo}”`,
    );

    if (MOD === 'Meta') {
      await ta.click();
      await page.keyboard.press('End');
      await page.keyboard.type(' More', { delay: TYPING_MS });
      const ctrl = await undoTyping(page, ta, 'Control+z', typed);
      await blurActive(page);
      check('in-field Ctrl+Z on macOS also runs the text undo', ctrl.value === typed && ctrl.kept, `${ctrl.presses}× Ctrl+Z → “${ctrl.value}”`);
    }
  });

  await step('re-opening the open project keeps history', async () => {
    const before = await probe(page);
    // what App's boot effect does again after a hot reload
    await page.evaluate(async ([url, id]) => {
      const persistence = await import(/* @vite-ignore */ url);
      await persistence.openProject(id);
    }, ['/src/editor/persistence.ts', projectId]);
    const after = await probe(page);
    check('hot-reload boot keeps the undo history', before.past > 0 && after.past === before.past && after.future === before.future, `past ${before.past} → ${after.past}`);
  });

  // ---------- 3. timeline cue drag: one step, timing restored, line re-selected ----------
  await step('cue drag → ⌘Z', async () => {
    const cue = page.getByTestId('cue-pickup-2').first();
    const box = (await cue.boundingBox())!;
    const inBefore = await lineIn(page, 1).inputValue();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    const inDragged = await lineIn(page, 1).inputValue();
    await page.getByTestId('line-row-0').click({ position: { x: 4, y: 4 } });
    await blurActive(page);
    const selBefore = await probe(page);
    await page.keyboard.press(`${MOD}+z`);
    const inUndone = await lineIn(page, 1).inputValue();
    const selAfter = await probe(page);
    await page.keyboard.press(`${MOD}+Shift+z`);
    const inRedone = await lineIn(page, 1).inputValue();
    check(
      'cue drag is one step: ⌘Z restores timing, ⇧⌘Z re-applies',
      inDragged !== inBefore && inUndone === inBefore && inRedone === inDragged,
      `in ${inBefore} → drag ${inDragged} → ⌘Z ${inUndone} → ⇧⌘Z ${inRedone}`,
    );
    check(
      'undo re-selects the line it changed',
      selBefore.selection.lineId === 'pickup-1' && selAfter.selection.lineId === 'pickup-2',
      `selected ${selBefore.selection.lineId} → after ⌘Z ${selAfter.selection.lineId}`,
    );
    await page.keyboard.press(`${MOD}+z`);
  });

  // ---------- 4. inspector number: typed commit and scrub ----------
  await step('inspector number → ⌘Z', async () => {
    await page.getByTestId('beat-agents-scene').click({ position: { x: 20, y: 10 } });
    const dur = page.getByTestId('beat-duration');
    const before = await dur.inputValue();
    await dur.click();
    await dur.fill('8');
    await dur.press('Enter');
    const committed = await dur.inputValue();
    await page.keyboard.press(`${MOD}+z`);
    const undone = await dur.inputValue();
    await page.keyboard.press(`${MOD}+Shift+z`);
    const redone = await dur.inputValue();
    await page.keyboard.press(`${MOD}+z`);
    check('inspector number: ⌘Z restores, ⇧⌘Z re-applies', committed === '8.00' && undone === before && redone === '8.00', `${before} → ${committed} → ⌘Z ${undone} → ⇧⌘Z ${redone}`);

    const box = (await dur.boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 70, box.y + box.height / 2, { steps: 12 });
    await page.mouse.up();
    const scrubbed = await dur.inputValue();
    await page.keyboard.press(`${MOD}+z`);
    const scrubUndone = await dur.inputValue();
    check('number scrub is one step', scrubbed !== before && scrubUndone === before, `${before} → scrub ${scrubbed} → ⌘Z ${scrubUndone}`);
  });

  // ---------- 5. ⌘Y and Ctrl variants ----------
  await step('⌘Y / Ctrl', async () => {
    const dur = page.getByTestId('beat-duration');
    const before = await dur.inputValue();
    await dur.click();
    await dur.fill('7.5');
    await dur.press('Enter');
    const seen: string[] = [];
    for (const [undoKey, redoKey] of [
      ['Control+z', 'Control+Shift+z'],
      ['Control+z', 'Control+y'],
      [`${MOD}+z`, `${MOD}+y`],
    ]) {
      await page.keyboard.press(undoKey);
      seen.push(await dur.inputValue());
      await page.keyboard.press(redoKey);
      seen.push(await dur.inputValue());
    }
    await page.keyboard.press(`${MOD}+z`);
    const expected = [before, '7.50', before, '7.50', before, '7.50'];
    check('Ctrl+Z, Ctrl+⇧Z, Ctrl+Y and ⌘Y', seen.join() === expected.join(), seen.join(' → '));
  });

  await page.screenshot({ path: path.join(OUT, 'undo-e2e.png') });

  // ---------- default project (read-only: opens the fixture without editing it) ----------
  await step('default project', async () => {
    const remembered = await page.evaluate(() => localStorage.getItem('muse.lastProject'));
    const fresh = await browser!.newContext({ viewport: { width: 1200, height: 800 } });
    const p = await fresh.newPage();
    const opened = async (url: string) => {
      await p.goto(url);
      await p.getByTestId('editor').waitFor({ timeout: 30000 });
      return new URL(p.url()).searchParams.get('project');
    };
    const plain = await opened(`${vite.url}/`);
    const missing = await opened(`${vite.url}/?project=gone-e2e-test`);
    await p.evaluate(() => localStorage.setItem('muse.lastProject', 'dev.scene-tune'));
    const devLast = await opened(`${vite.url}/`);
    await fresh.close();
    check(
      'opens parents-school-pickup by default, never a missing, test or dev project',
      plain === 'parents-school-pickup' && missing === 'parents-school-pickup' && devLast === 'parents-school-pickup' && remembered === null,
      `“/” → ${plain}; missing → ${missing}; last=dev.scene-tune → ${devLast}; test project remembered: ${remembered}`,
    );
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

const fixtureAfter = readFileSync(path.join(repoRoot, 'projects', 'parents-school-pickup.muse.json'), 'utf8');
check('fixture untouched', fixtureAfter === fixtureBefore);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshot in ${OUT}`);
process.exit(failed.length ? 1 : 0);
