// Capture benchmark: where per-frame time goes (setFrame vs screenshot) and how it scales with pages.
// Run: [BENCH_CHANNEL=chromium] npx tsx server/render/dev/capture-bench.ts [layer] [format] [extra chromium args...]
// BENCH_CHANNEL=chromium is what renders use (GPU compositing); unset measures the CPU-only headless shell.
import path from 'node:path';
import { chromium } from 'playwright';
import { getFormat } from '../../../src/engine/formats';
import type { LayerId } from '../../../src/engine/contracts';
import type { FormatId } from '../../../src/engine/schema';
import { PagePool, forEachFrameOnPages, renderPageUrl, type RenderPage } from '../browser';
import { REPO_ROOT, repoUrlPath } from '../paths';
import { startRenderServer } from '../viteServer';

const layer = (process.argv[2] ?? 'phone') as LayerId;
const format = getFormat((process.argv[3] ?? '9x16') as FormatId);
const extraArgs = process.argv.slice(4);
const frames = Array.from({ length: 48 }, (_, i) => 30 + i);

const server = await startRenderServer({ repoRoot: REPO_ROOT });
const channel = process.env.BENCH_CHANNEL || undefined;
const browser = await chromium.launch({ headless: true, channel, args: ['--force-color-profile=srgb', '--disable-lcd-text', '--hide-scrollbars', ...extraArgs] });
console.log(`channel ${channel ?? 'headless-shell'}`);
try {
  const url = renderPageUrl(server.url, {
    project: repoUrlPath(path.join(REPO_ROOT, 'projects/parents-school-pickup.muse.json')),
    format: format.id,
    layer,
    locale: 'en-US',
  });
  const type = layer === 'combined' ? 'jpeg' : 'png';
  console.log(`layer ${layer} ${format.id}, ${type}, args: ${extraArgs.join(' ') || '(none)'}`);

  const single = await PagePool.create(browser, format, 1);
  const { pages } = await single.load(url, layer !== 'combined', 1);
  const page = pages[0]!;
  let setMs = 0;
  let shotMs = 0;
  let bytes = 0;
  for (const frame of frames) {
    const t0 = performance.now();
    await page.setFrame(frame);
    const t1 = performance.now();
    const buf = await page.capture(type);
    const t2 = performance.now();
    setMs += t1 - t0;
    shotMs += t2 - t1;
    bytes += buf.length;
  }
  const n = frames.length;
  console.log(`1 page: setFrame ${(setMs / n).toFixed(1)} ms, capture ${(shotMs / n).toFixed(1)} ms, ${(bytes / n / 1024).toFixed(0)} KB/frame → ${((n * 1000) / (setMs + shotMs)).toFixed(1)} fps`);
  await single.close();

  for (const count of [2, 4, 6, 8]) {
    const pool = await PagePool.create(browser, format, count);
    const loaded = await pool.load(url, layer !== 'combined', count);
    const started = performance.now();
    await forEachFrameOnPages(loaded.pages, frames, async (p: RenderPage, frame) => {
      await p.setFrame(frame);
      await p.capture(type);
    });
    const seconds = (performance.now() - started) / 1000;
    console.log(`${count} pages: ${(n / seconds).toFixed(1)} fps`);
    await pool.close();
  }
} finally {
  await browser.close();
  await server.close();
}
