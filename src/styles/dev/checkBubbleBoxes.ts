// Measures the rendered scene bubbles at one frame and runs validate() with those boxes.
//   npx tsx src/styles/dev/checkBubbleBoxes.ts [--port 5207] [--project projects/parents-school-pickup.muse.json]
//     [--formats 9x16,16x9] [--locales en-US,ja-JP,de-DE] [--frame 230]
// Starts its own Vite (per-port cache dir, no HMR) and stops it when done.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { ensureFrameSources } from '../../../server/media/frames';
import type { BubbleBox } from '../../engine/contracts';
import { getFormat } from '../../engine/formats';
import { parseProject, type FormatId } from '../../engine/schema';
import { beatAt, buildTimeline, resolveLines } from '../../engine/timeline';
import { validate } from '../../engine/validate';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '5207' },
    project: { type: 'string', default: 'projects/parents-school-pickup.muse.json' },
    formats: { type: 'string', default: '9x16' },
    locales: { type: 'string', default: 'en-US,ja-JP,de-DE' },
    frame: { type: 'string', default: '230' },
  },
});

async function main(): Promise<void> {
  const port = Number(values.port);
  const frame = Number(values.frame);
  const repoRoot = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
  const project = parseProject(JSON.parse(await readFile(path.join(repoRoot, values.project), 'utf8')));
  const formats = values.formats.split(',') as FormatId[];
  const resolved = beatAt(buildTimeline(project), frame);
  if (resolved?.beat.type !== 'scene') throw new Error(`Frame ${frame} is not inside a scene beat`);
  const beat = resolved.beat;

  const frameSources = await ensureFrameSources(project, { repoRoot, formats: formats.map(getFormat) });
  const mapJson = JSON.stringify(frameSources);
  const mapName = `loc-check-${createHash('sha1').update(mapJson).digest('hex').slice(0, 12)}.json`;
  await mkdir(path.join(repoRoot, 'cache', 'frames'), { recursive: true });
  await writeFile(path.join(repoRoot, 'cache', 'frames', mapName), mapJson);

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

    for (const formatId of formats) {
      const format = getFormat(formatId);
      const page = await browser.newPage({ viewport: { width: format.width, height: format.height }, deviceScaleFactor: 1 });
      page.on('pageerror', (error) => console.error(`[page error] ${error.message}`));
      for (const locale of values.locales.split(',')) {
        const query = new URLSearchParams({ project: `/${values.project}`, format: formatId, layer: 'bubbles', locale, frameSources: `/cache/frames/${mapName}` });
        await page.goto(`http://127.0.0.1:${port}/render.html?${query}`);
        await page.waitForFunction(() => typeof window.__museRender !== 'undefined', undefined, { timeout: 60_000 });
        await page.evaluate(() => window.__museRender.init());
        await page.evaluate((f) => window.__museRender.setFrame(f), frame);
        const rects = await page.$$eval('[data-bubble-line]', (elements) =>
          elements.map((element) => {
            const r = element.getBoundingClientRect();
            return { lineId: element.getAttribute('data-bubble-line') ?? '', x: r.x, y: r.y, width: r.width, height: r.height };
          }),
        );

        const lines = resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames);
        const boxes: BubbleBox[] = rects.flatMap(({ lineId, ...rect }) => {
          const line = lines.find((l) => l.id === lineId);
          if (!line) return [];
          const visibleTo = resolved.start + Math.min(line.outFrame, beat.durationFrames);
          return [{ beatId: beat.id, lineId, speaker: line.speaker.id, rect, visibleFrom: resolved.start + line.inFrame, visibleTo }];
        });
        const warnings = validate({ project, format: formatId, locale, bubbleBoxes: boxes }).filter((w) => w.code.startsWith('bubble-'));
        console.log(`== ${formatId} ${locale} @ frame ${frame}: ${boxes.length} bubbles measured, ${warnings.length} bubble warnings`);
        for (const box of boxes) console.log(`   ${box.lineId}: x ${Math.round(box.rect.x)} y ${Math.round(box.rect.y)} w ${Math.round(box.rect.width)} h ${Math.round(box.rect.height)}`);
        for (const warning of warnings) console.log(`  [${warning.severity}] ${warning.code} — ${warning.message}`);
      }
      await page.close();
    }
  } finally {
    await browser?.close();
    await server?.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
