// Screenshots the motion tracks harness. Needs the API running (default port 8790):
//   PORT=8790 npx tsx server/index.ts &
//   npx tsx src/motion-ui/dev/shot.ts [--api 8790] [--port 5211] [--query 'preview=snap'] [--out /tmp/motion-ui.png]
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launchBrowser } from '../../../server/render/browser';
import { startRenderServer } from '../../../server/render/viteServer';

const { values } = parseArgs({
  options: {
    api: { type: 'string', default: '8790' },
    port: { type: 'string', default: '5211' },
    query: { type: 'string', default: '' },
    out: { type: 'string', default: '/tmp/motion-ui.png' },
  },
});
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
process.env.MUSE_API_PORT = values.api;
const cacheDir = path.join(repoRoot, 'node_modules', `.vite-motion-ui-${values.port}`);
const server = await startRenderServer({ repoRoot, port: Number(values.port), cacheDir });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 320 }, deviceScaleFactor: 2 });
  page.on('console', (m) => m.type() === 'error' && console.log(`[page] ${m.text()}`));
  await page.goto(`${server.url}/dev/motion-ui-tracks.html?${values.query}`);
  await page.waitForSelector('[data-ready="true"] svg[data-testid="motion-tracks"]', { timeout: 60_000 });
  await page.locator('[data-ready="true"]').screenshot({ path: values.out });
  console.log(values.out);
} finally {
  await browser.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
