// Dev screenshots through the same render page and capture path as exports.
//   npm run snap -- --project projects/x.muse.json --format 9x16 --layer combined --locale en-US \
//     --frames 0,24,48 --out /tmp/snap [--port 52xx] [--beats a,b] [--url http://127.0.0.1:5173] [--review-overlay reels,tiktok]
//     [--placeholder-labels]
// --format and --layer take comma lists; --frames takes 0,24,48 or 0-48 or 0-48:12.
// PLACEHOLDER pills are hidden, as in exports, unless --placeholder-labels is given.
// Files: <out>/<layer>_<format>_<locale>_f<frame>.png (overlays keep their alpha). --review-overlay adds
// combined 9x16 copies with that platform's player UI mock on top: ..._f<frame>_REVIEW-<platform>.png.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Browser } from 'playwright';
import { ensureFrameSources } from '../server/media/frames';
import { PagePool, launchBrowser, renderPageUrl } from '../server/render/browser';
import { startRenderServer, type RenderServer } from '../server/render/viteServer';
import type { LayerId } from '../src/engine/contracts';
import { FORMAT_IDS, getFormat } from '../src/engine/formats';
import { parseProject, type FormatId } from '../src/engine/schema';
import { parsePlatformList, type PlatformId } from '../src/overlays/platform/platforms';
import { reviewAppliesTo } from '../server/render/plan';

const LAYERS: LayerId[] = ['phone', 'bubbles', 'combined'];

function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex').slice(0, 12);
}

function parseFrames(spec: string): number[] {
  const frames: number[] = [];
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const range = /^(\d+)-(\d+)(?::(\d+))?$/.exec(part);
    if (range) {
      const step = Math.max(1, Number(range[3] ?? 1));
      for (let f = Number(range[1]); f <= Number(range[2]); f += step) frames.push(f);
    } else if (/^\d+(\.\d+)?$/.test(part)) {
      // Fractional frames render motion-blur sub-frame times, e.g. 128.75.
      frames.push(Number(part));
    } else {
      throw new Error(`Bad --frames entry "${part}" (use 0,24,48 or 0-48 or 0-48:12; fractions like 128.75 render sub-frames)`);
    }
  }
  return [...new Set(frames)];
}

function parseList<T extends string>(value: string, allowed: readonly T[], flag: string): T[] {
  const items = value.split(',').map((s) => s.trim()).filter(Boolean) as T[];
  const bad = items.filter((item) => !allowed.includes(item));
  if (!items.length || bad.length) throw new Error(`${flag} must be one or more of ${allowed.join(', ')} (got "${value}")`);
  return [...new Set(items)];
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      project: { type: 'string' },
      format: { type: 'string', default: '9x16' },
      layer: { type: 'string', default: 'combined' },
      locale: { type: 'string' },
      frames: { type: 'string', default: '0' },
      out: { type: 'string', default: '/tmp/snap' },
      port: { type: 'string' },
      url: { type: 'string' },
      beats: { type: 'string' },
      'review-overlay': { type: 'string' },
      'placeholder-labels': { type: 'boolean' },
    },
  });
  if (!values.project) throw new Error('--project <path/to/x.muse.json> is required');
  const formats = parseList<FormatId>(values.format, FORMAT_IDS, '--format');
  const layers = parseList<LayerId>(values.layer, LAYERS, '--layer');
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port > 0)) throw new Error(`--port expects a port number, got "${values.port}"`);
  const frames = parseFrames(values.frames);
  const beatIds = values.beats?.split(',').map((s) => s.trim()).filter(Boolean);
  const reviewOverlays = values['review-overlay'] ? parsePlatformList(values['review-overlay']) : [];
  if (reviewOverlays.length && !formats.some((f) => layers.some((l) => reviewAppliesTo(l, f)))) {
    throw new Error('--review-overlay only applies to --format 9x16 with --layer combined');
  }
  const outDir = path.resolve(values.out);

  // Real paths throughout: the repo is reached through a symlink.
  const repoRoot = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const projectAbs = await realpath(path.resolve(values.project));
  const project = parseProject(JSON.parse(await readFile(projectAbs, 'utf8')));
  const locale = values.locale ?? project.defaultLocale;
  const runDir = path.join(repoRoot, 'cache', 'jobs', `snap-${process.pid}-${Date.now()}`);
  await mkdir(runDir, { recursive: true });

  let projectRel = path.relative(repoRoot, projectAbs);
  if (projectRel.startsWith('..') || path.isAbsolute(projectRel)) {
    const copy = path.join(runDir, `${sha1(projectAbs)}-${path.basename(projectAbs)}`);
    await writeFile(copy, JSON.stringify(project, null, 2));
    projectRel = path.relative(repoRoot, copy);
  }
  const projectUrl = '/' + projectRel.split(path.sep).join('/');

  const started = Date.now();
  const frameSources = await ensureFrameSources(project, {
    repoRoot,
    formats: formats.map(getFormat),
    beatIds,
    // Video frames are whole; a sub-frame shows the nearest one.
    frames: [...new Set(frames.map(Math.round))],
    layers,
    locales: [locale],
    onProgress: (p) => p.done === 0 && console.log(`snap: ${p.message}`),
  });
  const frameSourcesFile = path.join(runDir, 'frameSources.json');
  await writeFile(frameSourcesFile, JSON.stringify(frameSources, null, 2));
  const frameSourcesUrl = '/' + path.relative(repoRoot, frameSourcesFile).split(path.sep).join('/');
  await mkdir(outDir, { recursive: true });

  let server: RenderServer | undefined;
  let browser: Browser | undefined;
  // A private Vite dep cache per port (or per run without --port) so parallel snaps never share one.
  const cacheDir = path.join(repoRoot, 'node_modules', port ? `.vite-snap-${port}` : `.vite-snap-${process.pid}`);
  try {
    let baseUrl = values.url;
    if (!baseUrl) {
      server = await startRenderServer({ repoRoot, port, cacheDir });
      baseUrl = server.url;
    }
    browser = await launchBrowser();
    for (const formatId of formats) {
      const format = getFormat(formatId);
      const pool = await PagePool.create(browser, format, 1, {
        onConsole: (type, text) => {
          if (type === 'error' || type === 'warning' || type === 'pageerror') console.log(`[page ${type}] ${text}`);
        },
      });
      try {
        for (const layer of layers) {
          const variants: (PlatformId | undefined)[] = [undefined, ...(reviewAppliesTo(layer, formatId) ? reviewOverlays : [])];
          for (const reviewOverlay of variants) {
            const url = renderPageUrl(baseUrl, {
              project: projectUrl,
              format: formatId,
              layer,
              locale,
              frameSources: frameSourcesUrl,
              beats: beatIds,
              reviewOverlay,
              placeholderLabels: values['placeholder-labels'],
            });
            const { info, pages } = await pool.load(url, layer !== 'combined', 1);
            const page = pages[0]!;
            const suffix = reviewOverlay ? `_REVIEW-${reviewOverlay}` : '';
            console.log(`snap: ${project.id} ${formatId} ${layer} ${locale}${suffix}: ${info.durationFrames} frames @ ${info.fps} fps`);
            for (const frame of frames) {
              if (frame >= info.durationFrames) console.warn(`snap: frame ${frame} is past the end (${info.durationFrames} frames)`);
              await page.setFrame(frame);
              const file = path.join(outDir, `${layer}_${formatId}_${locale}_f${frame}${suffix}.png`);
              await writeFile(file, await page.capture('png'));
              console.log(file);
            }
            const { mediaErrors = [] } = (await page.diagnostics({ bubbleBoxes: false })) ?? {};
            for (const message of mediaErrors) console.warn(`snap: warning: ${message}`);
          }
        }
      } finally {
        await pool.close();
      }
    }
    console.log(`snap: done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    await rm(runDir, { recursive: true, force: true }).catch(() => undefined);
    if (!port) await rm(cacheDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
