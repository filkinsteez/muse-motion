// Screenshots dev/loc-text.html: npx tsx src/styles/dev/shootLocText.ts [--port 5207] [--out /tmp/snap-loc] [--name loc-text] [--query 'width=660&ja=…']
// Starts its own Vite (per-port cache dir, no HMR) and stops it when done.
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '5207' },
    out: { type: 'string', default: '/tmp/snap-loc' },
    name: { type: 'string', default: 'loc-text' },
    query: { type: 'string', default: '' },
  },
});

async function main(): Promise<void> {
  const port = Number(values.port);
  const outDir = path.resolve(values.out);
  const repoRoot = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
  await mkdir(outDir, { recursive: true });

  let server: ViteDevServer | undefined;
  let browser: Browser | undefined;
  try {
    server = await createServer({
      root: repoRoot,
      configFile: path.join(repoRoot, 'vite.config.ts'),
      cacheDir: path.join(repoRoot, 'node_modules', `.vite-loc-${port}`),
      logLevel: 'warn',
      clearScreen: false,
      server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
    });
    await server.listen();

    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 2360, height: 1200 }, deviceScaleFactor: 1 });
    page.on('pageerror', (error) => console.error(`[page error] ${error.message}`));
    const query = new URLSearchParams(values.query).toString();
    await page.goto(`http://127.0.0.1:${port}/dev/loc-text.html${query ? `?${query}` : ''}`);
    await page.waitForFunction(() => window.__locHarnessReady === true, undefined, { timeout: 60_000 });
    const file = path.join(outDir, `${values.name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
  } finally {
    await browser?.close();
    await server?.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
