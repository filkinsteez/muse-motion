/// <reference types="node" />
// Captures dev/thread-harness.html at deviceScaleFactor 2 for a list of frames.
// npx tsx src/compositions/thread/dev/capture.ts --port 5203 --out /tmp/thread-shots \
//   --frames -1,3,27,51,120 --query "stroke=1" --prefix figma
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { HarnessWindow } from './harnessApi';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const port = Number(arg('port', '5203'));
  const out = arg('out', '/tmp/thread-shots');
  const frames = arg('frames', '-1,3,27,51,120').split(',').map(Number);
  const query = arg('query', 'stroke=1');
  const prefix = arg('prefix', 'thread');
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 880 }, deviceScaleFactor: 2 });
    page.on('console', (msg) => console.log(`[page:${msg.type()}] ${msg.text()}`));
    page.on('pageerror', (err) => console.error(`[page error] ${err.message}`));
    const url = `http://127.0.0.1:${port}/dev/thread-harness.html?frame=${frames[0]}&${query}`;
    await page.goto(url);
    const info = await page.evaluate(() => (window as HarnessWindow).__threadHarness!.ready);
    console.log(`harness ${url}\n  ${JSON.stringify(info)}`);
    for (const frame of frames) {
      await page.evaluate((f) => (window as HarnessWindow).__threadHarness!.setFrame(f), frame);
      const file = join(out, `${prefix}-f${frame < 0 ? `m${-frame}` : frame}.png`);
      await page.locator('#capture').screenshot({ path: file, omitBackground: true });
      console.log(file);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
