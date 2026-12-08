/// <reference types="node" />
// Captures dev/space-harness.html at deviceScaleFactor 2 for a list of frames.
// npx tsx src/compositions/space/dev/capture.ts --port 5203 --out /tmp/space-shots --frames -1,6,20,40,70 --prefix space
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { SpaceHarnessWindow } from './harnessApi';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

async function main(): Promise<void> {
  const port = Number(arg('port', '5203'));
  const out = arg('out', '/tmp/space-shots');
  const frames = arg('frames', '-1,6,20,40,70').split(',').map(Number);
  const query = arg('query', '');
  const prefix = arg('prefix', 'space');
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 880 }, deviceScaleFactor: 2 });
    page.on('pageerror', (err) => console.error(`[page error] ${err.message}`));
    const url = `http://127.0.0.1:${port}/dev/space-harness.html?frame=${frames[0]}${query ? `&${query}` : ''}`;
    await page.goto(url);
    const info = await page.evaluate(() => (window as SpaceHarnessWindow).__spaceHarness!.ready);
    console.log(`harness ${url}\n  ${JSON.stringify(info)}`);
    for (const frame of frames) {
      await page.evaluate((f) => (window as SpaceHarnessWindow).__spaceHarness!.setFrame(f), frame);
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
