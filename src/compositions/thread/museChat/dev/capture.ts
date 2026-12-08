/// <reference types="node" />
// Captures dev/musechat-harness.html at deviceScaleFactor 2 for Figma states and/or clock frames.
// npx tsx src/compositions/thread/museChat/dev/capture.ts --port 5203 --out /tmp/musechat \
//   --states typing,sent,reply --frames -6,10,30 --query "figma=1&keyboard=1&keys=0" --prefix figma
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import type { MuseChatHarnessWindow } from './harnessApi';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1]! : fallback;
}

async function main(): Promise<void> {
  const port = Number(arg('port', '5203'));
  const out = arg('out', '/tmp/musechat');
  const states = arg('states', 'typing,sent,reply').split(',').filter(Boolean);
  const frames = arg('frames', '').split(',').filter(Boolean).map(Number);
  const query = arg('query', '');
  const prefix = arg('prefix', 'musechat');
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 880 }, deviceScaleFactor: 2 });
    page.on('console', (msg) => console.log(`[page:${msg.type()}] ${msg.text()}`));
    page.on('pageerror', (err) => console.error(`[page error] ${err.message}`));
    const url = `http://127.0.0.1:${port}/dev/musechat-harness.html?${query}`;
    await page.goto(url);
    const info = await page.evaluate(() => (window as MuseChatHarnessWindow).__museChatHarness!.ready);
    console.log(`harness ${url}\n  ${JSON.stringify(info)}`);
    const shots: [string, number][] = [
      ...states.map((s): [string, number] => [s, info.states[s as keyof typeof info.states]]),
      ...frames.map((f): [string, number] => [`f${f < 0 ? `m${-f}` : f}`, f]),
    ];
    for (const [name, frame] of shots) {
      await page.evaluate((f) => (window as MuseChatHarnessWindow).__museChatHarness!.setFrame(f), frame);
      const file = join(out, `${prefix}-${name}.png`);
      await page.locator('#capture').screenshot({ path: file, omitBackground: true });
      console.log(`${file} (frame ${frame})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
