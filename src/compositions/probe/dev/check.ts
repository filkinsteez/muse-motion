// Probe check: renders dev/scene-probe.html per format and frame, saves overlay screenshots, and fails when
// useBubbleBoxes() disagrees with the rendered bubbles. Use frames where every visible bubble has settled.
//   npx tsx src/compositions/probe/dev/check.ts --port 5201 --project projects/parents-school-pickup.muse.json \
//     --formats 9x16,16x9,4x5 --frames 115,165,215,260 --out /tmp/scene-probe [--locale en-US] [--layer combined]
//     [--scale 0.37 (render the stage scaled, like the editor preview)]
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { ensureFrameSources } from '../../../../server/media/frames';
import { FORMAT_IDS, getFormat } from '../../../engine/formats';
import { parseProject, type FormatId } from '../../../engine/schema';
import type { SceneProbeReport } from './harness';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      project: { type: 'string', default: 'projects/parents-school-pickup.muse.json' },
      formats: { type: 'string', default: FORMAT_IDS.join(',') },
      frames: { type: 'string', default: '115,165,215,260' },
      locale: { type: 'string' },
      layer: { type: 'string', default: 'combined' },
      out: { type: 'string', default: '/tmp/scene-probe' },
      port: { type: 'string', default: '5201' },
      scale: { type: 'string', default: '1' },
    },
  });
  const formats = values.formats.split(',').map((f) => f.trim()) as FormatId[];
  for (const f of formats) if (!FORMAT_IDS.includes(f)) throw new Error(`Unknown format ${f}`);
  const frames = values.frames.split(',').map((f) => Number(f.trim()));
  const port = Number(values.port);
  const outDir = path.resolve(values.out);

  const repoRoot = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'));
  const projectAbs = await realpath(path.resolve(values.project));
  const projectRel = path.relative(repoRoot, projectAbs);
  if (projectRel.startsWith('..')) throw new Error('--project must live inside the repo (e.g. projects/dev/scene-*.muse.json)');
  const project = parseProject(JSON.parse(await readFile(projectAbs, 'utf8')));
  const locale = values.locale ?? project.defaultLocale;

  const frameSources = await ensureFrameSources(project, { repoRoot, formats: formats.map(getFormat) });
  const mapJson = JSON.stringify(frameSources, null, 2);
  const mapName = `scene-probe-${createHash('sha1').update(mapJson).digest('hex').slice(0, 12)}.json`;
  await mkdir(path.join(repoRoot, 'cache', 'frames'), { recursive: true });
  await writeFile(path.join(repoRoot, 'cache', 'frames', mapName), mapJson);
  await mkdir(outDir, { recursive: true });

  let server: ViteDevServer | undefined;
  let browser: Browser | undefined;
  let failures = 0;
  const warningsByFormat = new Map<FormatId, string[]>();
  try {
    server = await createServer({
      root: repoRoot,
      configFile: path.join(repoRoot, 'vite.config.ts'),
      cacheDir: path.join(repoRoot, 'node_modules', `.vite-scene-${port}`),
      logLevel: 'warn',
      clearScreen: false,
      server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
    });
    await server.listen();
    browser = await chromium.launch();

    for (const format of formats) {
      const spec = getFormat(format);
      const page = await browser.newPage({ viewport: { width: spec.width, height: spec.height }, deviceScaleFactor: 1 });
      page.on('pageerror', (error) => console.log(`[page error] ${error.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.log(`[page error] ${msg.text()}`);
      });
      for (const frame of frames) {
        const query = new URLSearchParams({
          project: '/' + projectRel.split(path.sep).join('/'),
          format,
          layer: values.layer,
          locale,
          frame: String(frame),
          mode: 'render',
          frameSources: `/cache/frames/${mapName}`,
          scale: values.scale,
        });
        await page.goto(`http://127.0.0.1:${port}/dev/scene-probe.html?${query}`, { waitUntil: 'load' });
        await page.waitForFunction(
          () => (window.__sceneProbe?.boxes.length ?? 0) > 0 && Array.from(document.images).every((img) => img.complete),
          undefined,
          { timeout: 60_000 },
        );
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        });
        const report = (await page.evaluate(() => window.__sceneProbe)) as SceneProbeReport;
        const suffix = values.scale === '1' ? '' : `_x${values.scale}`;
        const file = path.join(outDir, `probe_${format}_${locale}_f${frame}${suffix}.png`);
        await page.screenshot({ path: file });
        const boxes = report.visible.map((b) => `${b.lineId}@(${b.rect.x},${b.rect.y} ${Math.round(b.rect.width)}x${Math.round(b.rect.height)})`);
        console.log(`${format} f${frame}: ${boxes.join('  ') || '(no bubbles)'}  → ${file}`);
        for (const m of report.mismatches) console.log(`  MISMATCH ${m}`);
        failures += report.mismatches.length;
        warningsByFormat.set(format, report.warnings);
      }
      await page.close();
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
  }
  for (const [format, warnings] of warningsByFormat) {
    console.log(`${format} bubble warnings: ${warnings.length ? '' : 'none'}`);
    for (const w of warnings) console.log(`  ${w}`);
  }
  if (failures) throw new Error(`${failures} probe mismatch(es)`);
  console.log('probe check: all rendered bubbles match useBubbleBoxes()');
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exit(1);
  },
);
