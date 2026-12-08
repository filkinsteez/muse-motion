// Dev-only, read-only check of a running editor: top bar, asset bin (rail, drop zone, categories, order, no
// placeholder badges), Phone inspector (punch in, space picker), export popover (motion blur), no left stripes:
//   EDITOR_URL=http://127.0.0.1:5173 npx tsx src/editor/dev/rail-shots.ts      (OUT=/tmp/muse-rail, CHANNEL=chrome)
// Every request that could write (non-GET /api) is aborted, and the browser profile is fresh.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import type { Asset, Project } from '../../engine/schema';
import { newestFirst } from '../model/edit';

const BASE = process.env.EDITOR_URL ?? 'http://127.0.0.1:5173';
const OUT = process.env.OUT ?? '/tmp/muse-rail';
mkdirSync(OUT, { recursive: true });
const results: { step: string; ok: boolean; detail?: string }[] = [];
const check = (step: string, ok: boolean, detail?: string) => {
  results.push({ step, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step}${detail ? ` — ${detail}` : ''}`);
};

const tileIds = (page: Page, kind: string) =>
  page.getByTestId(`asset-group-${kind}`).locator('[data-testid^="asset-"][draggable=true]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice('asset-'.length)));

const browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, headless: true });
const errors: string[] = [];
let blockedWrites = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
  await page.route('**/api/**', (route) => {
    if (route.request().method() === 'GET') return route.continue();
    blockedWrites++;
    return route.abort();
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(`${BASE}/`);
  await page.getByTestId('editor').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  const key = new URL(page.url()).searchParams.get('project') ?? '';
  const project = (await (await fetch(`${BASE}/api/projects/${encodeURIComponent(key)}`)).json()) as Project;

  const header = page.locator('header').first();
  const first = await header.evaluate((h) => {
    const left = h.firstElementChild;
    const kid = left?.firstElementChild as HTMLElement | null;
    return { tag: kid?.tagName ?? '', cls: kid?.className ?? '' };
  });
  const status = (await page.getByTestId('save-status').boundingBox())!;
  const leftOfTitle = await header.evaluate((h) => h.firstElementChild?.querySelectorAll('svg').length ?? 0);
  check('top bar starts with the logo; no reopen button', first.tag === 'DIV' && String(first.cls).includes('rounded-md'), `${first.tag}.${String(first.cls).split(' ').slice(0, 2).join('.')}`);
  check('no checkmark next to the title while saved', status.width <= 1 && leftOfTitle <= 1, `save-status ${Math.round(status.width)}×${Math.round(status.height)} px · ${leftOfTitle} icon(s) in the title group`);
  await page.screenshot({ path: path.join(OUT, 'expanded.png') });

  // ---------- asset bin ----------
  const zone = (await page.getByTestId('asset-drop-zone').innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
  check('drop zone reads on two lines', zone.length === 2, JSON.stringify(zone));
  const badges = await page.getByTestId('assets-panel').evaluate((panel) =>
    [...panel.querySelectorAll<HTMLElement>('*')].filter((el) => /bg-warning/.test(String(el.className)) || el.textContent?.trim().toLowerCase() === 'placeholder').length,
  );
  check('no yellow placeholder badges on asset tiles', badges === 0, `${badges} found · ${project.assets.filter((a) => a.placeholder).length} assets are flagged placeholder`);
  const kinds = [...new Set(project.assets.map((a) => a.kind))];
  const order: string[] = [];
  for (const kind of kinds) {
    const expected = newestFirst(project.assets.filter((a: Asset) => a.kind === kind)).map((a) => a.id);
    const shown = await tileIds(page, kind);
    if (shown.join(',') !== expected.join(',')) order.push(`${kind}: shown ${shown.join(', ')} · expected ${expected.join(', ')}`);
  }
  check('every category lists newest first', order.length === 0, order.join(' | ') || kinds.join(', '));
  const firstKind = kinds[0];
  await page.getByTestId(`asset-group-toggle-${firstKind}`).click();
  const folded = (await page.getByTestId(`asset-group-${firstKind}`).getAttribute('data-collapsed')) === 'true' && (await tileIds(page, firstKind)).length === 0;
  await page.getByTestId(`asset-group-toggle-${firstKind}`).click();
  const unfolded = (await tileIds(page, firstKind)).length > 0;
  check('categories fold and unfold', folded && unfolded, `${firstKind}: folded ${folded} · unfolded ${unfolded}`);
  await page.getByTestId('assets-panel').screenshot({ path: path.join(OUT, 'assets-panel.png') });

  // ---------- phone inspector ----------
  const phones = project.beats.filter((b) => b.type === 'phone' && b.enabled !== false);
  const withSpace = phones.find((b) => b.type === 'phone' && b.screen.some((s) => s.kind === 'space'));
  if (withSpace) {
    await page.getByTestId(`beat-${withSpace.id}`).click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(600);
    const picker = page.getByRole('combobox', { name: 'Space' });
    const label = (await picker.count()) ? await picker.first().innerText() : '(none)';
    const animate = await page.getByRole('switch', { name: 'Animate shared space build' }).count();
    await page.getByTestId('screens').screenshot({ path: path.join(OUT, 'space-picker.png') });
    check('a Shared space screen shows the Space picker and Animate', /Family hub|Field Notebook/.test(label) && animate > 0, `${withSpace.id}: “${label.trim()}”`);
  } else check('a Shared space screen shows the Space picker and Animate', false, 'no phone beat with a shared space in this project');
  const withPunch = phones.find((b) => b.type === 'phone' && b.punchIn) ?? phones[0];
  if (withPunch) {
    await page.getByTestId(`beat-${withPunch.id}`).click({ position: { x: 20, y: 30 } });
    await page.waitForTimeout(600);
    const advancedOpen = (await page.getByRole('button', { name: 'Advanced' }).getAttribute('aria-expanded')) === 'true';
    const framing = await page.getByTestId('phone-framing').locator('input').count();
    const toggle = page.getByRole('switch', { name: 'Punch in' });
    const on = (await toggle.getAttribute('aria-checked')) === 'true';
    const fields = await page.getByTestId('punch-in').locator('input').count();
    const mode = await page.getByTestId(`punch-in-${withPunch.id}`).getAttribute('data-mode').catch(() => null);
    const scaleSlider = await page.getByTestId('phone-framing').getByRole('slider').count();
    await page.getByTestId('inspector').screenshot({ path: path.join(OUT, 'punch-in.png') }).catch(() => page.screenshot({ path: path.join(OUT, 'punch-in.png') }));
    await page.getByTestId('timeline').screenshot({ path: path.join(OUT, 'timeline.png') });
    check(
      'Framing (X / Y / Scale %) and Punch in show without opening Advanced; a punch in shows on the timeline (cut marker or zoom bar)',
      !advancedOpen && framing === 3 && scaleSlider === 1 && (await toggle.count()) === 1 && (on ? (mode === 'cut' ? fields === 4 : mode === 'zoom' && fields === 5) : fields === 0),
      `${withPunch.id}: framing ${framing} fields · punch in ${on ? `on (${mode}), ${fields} fields` : 'off'}`,
    );
  }

  // ---------- export ----------
  await page.getByTestId('open-export').click();
  await page.getByTestId('export-panel').waitFor({ timeout: 5000 });
  const blur = page.getByTestId('export-motion-blur');
  const blurOn = (await blur.getAttribute('aria-checked')) === 'true';
  const blurLabel = await page.getByTestId('export-panel').getByText('Motion blur').count();
  await page.getByTestId('export-panel').screenshot({ path: path.join(OUT, 'export.png') });
  check('Export has a Motion blur switch, on by default', blurOn && blurLabel === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ---------- stripes ----------
  const scene = page.locator('[data-testid^="beat-"]').filter({ hasText: '(scene)' }).first();
  if (await scene.count()) await scene.click({ position: { x: 20, y: 30 } });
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
  await page.screenshot({ path: path.join(OUT, 'dialogue.png') });
  check('no colored left-edge stripes (dialogue rows, cue bars, cards)', stripes.length === 0, `${rows} dialogue rows · offenders: ${stripes.slice(0, 5).join(' | ') || 'none'}`);

  // ---------- rail ----------
  await page.getByTestId('collapse-assets').click();
  await page.waitForTimeout(500);
  const rail = (await page.getByTestId('panel-left').boundingBox())!;
  const railButtons = await page.getByTestId('assets-rail').locator('button').count();
  const railText = (await page.getByTestId('assets-rail').innerText()).trim();
  check('collapsed to a slim rail with one icon', rail.width >= 30 && rail.width <= 44 && railButtons === 1 && railText === '', `${Math.round(rail.width)} px · ${railButtons} button(s) · text “${railText}”`);
  await page.screenshot({ path: path.join(OUT, 'rail.png'), clip: { x: 0, y: 0, width: 220, height: 360 } });
  await page.getByTestId('expand-assets').click();
  await page.waitForTimeout(500);
  const open = (await page.getByTestId('panel-left').boundingBox())!;
  check('clicking the rail opens the bin again', open.width >= 200, `${Math.round(open.width)} px`);

  check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  check('nothing tried to write', blockedWrites === 0, `${blockedWrites} blocked`);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
