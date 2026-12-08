// Pixel parity between the export path (render.html) and the editor environment (dev/ui-parity.html: the
// editor stylesheet, `editor-ui` on <body> and a wrapper, dark color scheme, <Composition/> at 1:1).
// CLI: src/ui/dev/parity-check.ts. Smoke test: src/ui/dev/parity.smoke.test.ts.
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser, BrowserContext } from 'playwright';
import { ensureFrameSources } from '../../../server/media/frames';
import { launchBrowser, RenderPage, renderPageUrl } from '../../../server/render/browser';
import { startRenderServer, type RenderServer } from '../../../server/render/viteServer';
import type { LayerId } from '../../engine/contracts';
import type { RenderMode } from '../../engine/FrameContext';
import { getFormat, type FormatSpec } from '../../engine/formats';
import { parseProject, type FormatId, type Frame } from '../../engine/schema';
import { beatAt, buildTimeline } from '../../engine/timeline';
import { diffPng, type PixelDiff } from './pixelDiff';

/**
 * The fixture's four beats, with frames that hit the phone entrance, the request chat mid-reveal/settled,
 * scene bubbles revealing and settled, the animated Shared Space payoff, and the end card revealing and settled.
 */
export const FIXTURE_PARITY = {
  projectPath: 'projects/parents-school-pickup.muse.json',
  beatIds: ['request-phone', 'agents-scene', 'payoff-phone', 'end-card'],
  frames: [10, 82, 160, 260, 320, 345, 362, 410],
  formats: ['9x16', '16x9'] as FormatId[],
};

export type ParityVariant = 'render' | 'preview' | 'hostile' | 'unscoped' | 'unpinned';

interface VariantConfig {
  mode: RenderMode;
  editorParams: Record<string, string>;
  /** Largest per-channel pixel difference that still passes. Computed styles must always match exactly. */
  maxDelta: number;
  /** Negative control: expected to differ, never fails the run. */
  control?: boolean;
}

/**
 * render: render mode, videos from the same extracted frames as the export.
 * preview: preview mode, as the editor runs it. Scene frames compare the bubbles layer: a preview plate is a <video>
 *   that Playwright's Chromium can't decode (the export never uses one). Images get their decode requested before
 *   they first paint, as render mode's useImageReady does; without that, Chromium may rasterize a downscaled image
 *   through a different path (up to 61 levels off). What remains is GPU raster timing noise of a level or so.
 * hostile: render mode with typography on every ancestor that the composition must ignore.
 * unscoped, unpinned: negative controls. The stock global Tailwind and shadcn CSS; the composition root without its
 *   inherited-property reset.
 */
const VARIANTS: Record<ParityVariant, VariantConfig> = {
  render: { mode: 'render', editorParams: {}, maxDelta: 0 },
  preview: { mode: 'preview', editorParams: {}, maxDelta: 2 },
  hostile: { mode: 'render', editorParams: { hostile: '1' }, maxDelta: 1 },
  unscoped: { mode: 'render', editorParams: { css: 'unscoped' }, maxDelta: 0, control: true },
  unpinned: { mode: 'render', editorParams: { unpinned: '1' }, maxDelta: 0, control: true },
};

export const PARITY_VARIANTS: ParityVariant[] = ['render', 'preview', 'hostile'];
export const CONTROL_VARIANTS: ParityVariant[] = ['unscoped', 'unpinned'];

/** Inherited on purpose: they don't change the picture, and the editor sets them on the stage. */
const PIXEL_NEUTRAL_PROPERTIES = new Set(['cursor', 'pointer-events', 'user-select', '-webkit-user-select', '-webkit-tap-highlight-color']);

export interface ParityOptions {
  repoRoot: string;
  projectPath: string;
  beatIds: string[];
  frames: Frame[];
  formats: FormatId[];
  variants?: ParityVariant[];
  /** Absolute output folder; emptied first. */
  outDir: string;
  /** Use a running Vite server instead of starting one. */
  baseUrl?: string;
  /** Port for the Vite server this run starts (default: a free port). */
  port?: number;
  /** A `npm run snap` folder captured earlier; render.html captures are compared against it too. */
  baselineDir?: string;
  /** Extra query parameters for dev/ui-parity.html, applied after the variant's (e.g. decodeEarly=0). */
  editorParams?: Record<string, string>;
  log?: (line: string) => void;
}

export interface ParityComparison {
  variant: ParityVariant;
  format: FormatId;
  frame: Frame;
  beatId: string;
  layer: LayerId;
  mode: RenderMode;
  pixels: PixelDiff;
  /** Computed-style differences anywhere in the composition subtree (pixel-neutral properties excluded). */
  styleDiffs: string[];
  /** No style differences and pixels within the variant's tolerance. Controls are expected to fail. */
  pass: boolean;
  control: boolean;
  files: { render: string; editor: string; diff?: string };
}

export interface BaselineComparison {
  file: string;
  pixels?: PixelDiff;
  missing?: boolean;
}

export interface ParityReport {
  ok: boolean;
  comparisons: ParityComparison[];
  baseline: BaselineComparison[];
  /** What the editor stylesheet set on the composition's parent vs. what the composition root computed. */
  host: Record<string, { parent: Record<string, string>; composition: Record<string, string> }>;
}

interface StyledElement {
  path: string;
  styles: Record<string, string>;
}

// The two functions below run in the page via page.evaluate. They must not declare named inner functions: tsx
// wraps those in a __name() helper that doesn't exist in the browser.

/** Every computed property of every element in the composition, in document order, custom properties excluded. */
function collectStyles(): StyledElement[] {
  const root = document.querySelector('[data-muse-composition]');
  if (!root) throw new Error('No [data-muse-composition] on the page');
  const out: StyledElement[] = [];
  const stack: [Element, string][] = [[root, 'composition']];
  while (stack.length) {
    const [el, at] = stack.pop()!;
    const computed = getComputedStyle(el);
    const styles: Record<string, string> = {};
    for (let i = 0; i < computed.length; i++) {
      const name = computed.item(i);
      if (!name.startsWith('--')) styles[name] = computed.getPropertyValue(name);
    }
    out.push({ path: at, styles });
    for (let i = el.children.length - 1; i >= 0; i--) {
      const child = el.children[i]!;
      stack.push([child, `${at} > ${child.tagName.toLowerCase()}:${i}`]);
    }
  }
  return out;
}

const HOST_PROPERTIES = ['color', 'color-scheme', 'font-size', 'line-height', 'font-family', '-webkit-font-smoothing', 'text-transform', 'writing-mode', 'direction'];

/** Key inherited properties on the composition's parent and on the composition root. */
function hostStyles(props: string[]): { parent: Record<string, string>; composition: Record<string, string> } {
  const root = document.querySelector('[data-muse-composition]');
  if (!root?.parentElement) throw new Error('No [data-muse-composition] on the page');
  const parent = getComputedStyle(root.parentElement);
  const composition = getComputedStyle(root);
  return {
    parent: Object.fromEntries(props.map((p) => [p, parent.getPropertyValue(p)])),
    composition: Object.fromEntries(props.map((p) => [p, composition.getPropertyValue(p)])),
  };
}

function compareStyles(render: StyledElement[], editor: StyledElement[]): string[] {
  const diffs: string[] = [];
  if (render.length !== editor.length) diffs.push(`element count: ${render.length} on render.html, ${editor.length} in the editor`);
  for (let i = 0; i < Math.min(render.length, editor.length); i++) {
    const a = render[i]!;
    const b = editor[i]!;
    if (a.path !== b.path) {
      diffs.push(`structure differs: ${a.path} vs ${b.path}`);
      break;
    }
    for (const [prop, value] of Object.entries(a.styles)) {
      if (PIXEL_NEUTRAL_PROPERTIES.has(prop) || b.styles[prop] === value) continue;
      diffs.push(`${a.path} ${prop}: ${value} on render.html, ${b.styles[prop] ?? '(missing)'} in the editor`);
    }
  }
  return diffs;
}

function urlPath(repoRoot: string, absPath: string): string {
  return '/' + path.relative(repoRoot, absPath).split(path.sep).join('/');
}

async function newContext(browser: Browser, format: FormatSpec, colorScheme: 'light' | 'dark'): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: format.width, height: format.height }, deviceScaleFactor: 1, colorScheme });
  await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  return context;
}

/** Loads `url` into `page` unless it is already showing it. */
async function show(page: RenderPage, url: string, transparent: boolean, loaded: Map<RenderPage, string>): Promise<void> {
  if (loaded.get(page) === url) return;
  await page.load(url, transparent);
  loaded.set(page, url);
}

export async function runParity(opts: ParityOptions): Promise<ParityReport> {
  const log = opts.log ?? (() => undefined);
  const variants = opts.variants ?? PARITY_VARIANTS;
  // Real paths throughout: the repo is reached through a symlink.
  const repoRoot = await realpath(opts.repoRoot);
  const projectAbs = path.resolve(repoRoot, opts.projectPath);
  const projectJson = await readFile(projectAbs, 'utf8');
  const project = parseProject(JSON.parse(projectJson));
  const locale = project.defaultLocale;
  const timeline = buildTimeline(project, { beatIds: opts.beatIds });
  const outDir = path.resolve(opts.outDir);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, 'render'), { recursive: true });

  const jobDir = path.join(repoRoot, 'cache', 'jobs', `ui-parity-${process.pid}-${Date.now()}`);
  await mkdir(jobDir, { recursive: true });
  // Both pages read this copy, so a fixture edit by another worker mid-run can't make them disagree.
  const projectSnapshot = path.join(jobDir, path.basename(projectAbs));
  await writeFile(projectSnapshot, projectJson);
  const frameSources = await ensureFrameSources(project, {
    repoRoot,
    formats: opts.formats.map(getFormat),
    beatIds: opts.beatIds,
    frames: opts.frames,
    layers: ['combined', 'bubbles'],
  });
  const frameSourcesFile = path.join(jobDir, 'frameSources.json');
  await writeFile(frameSourcesFile, JSON.stringify(frameSources));
  const projectUrl = urlPath(repoRoot, projectSnapshot);
  const frameSourcesUrl = urlPath(repoRoot, frameSourcesFile);

  const report: ParityReport = { ok: true, comparisons: [], baseline: [], host: {} };
  const onConsole = (type: string, text: string) => {
    if (type === 'error' || type === 'pageerror') log(`[page ${type}] ${text}`);
  };
  let server: RenderServer | undefined;
  let browser: Browser | undefined;
  // A private Vite dep cache per port (or per run) so parallel runs never share one, as scripts/snap.ts does.
  const cacheDir = path.join(repoRoot, 'node_modules', opts.port ? `.vite-ui-parity-${opts.port}` : `.vite-ui-parity-${process.pid}`);
  try {
    let baseUrl = opts.baseUrl;
    if (!baseUrl) {
      server = await startRenderServer({ repoRoot, port: opts.port, cacheDir });
      baseUrl = server.url;
    }
    browser = await launchBrowser();
    for (const formatId of opts.formats) {
      const format = getFormat(formatId);
      // Exports capture in a light context; the editor page gets a dark OS preference, like a Mac in dark mode.
      const renderContext = await newContext(browser, format, 'light');
      const editorContext = await newContext(browser, format, 'dark');
      try {
        const renderPage = await RenderPage.open(renderContext, { onConsole });
        const editorPage = await RenderPage.open(editorContext, { onConsole });
        const loaded = new Map<RenderPage, string>();
        const renderCaptures = new Map<string, Buffer>();
        for (const variant of variants) {
          await mkdir(path.join(outDir, variant), { recursive: true });
          const config = VARIANTS[variant];
          const { mode } = config;
          for (const frame of opts.frames) {
            const resolved = beatAt(timeline, frame);
            if (!resolved) throw new Error(`Frame ${frame} is past the end of the timeline (${timeline.durationFrames} frames)`);
            // Phone3D intentionally renders at 1x dpr in preview mode vs 2x supersampling in render mode;
            // the `render` and `hostile` variants still verify full WebGL pixel & stylesheet parity on these frames.
            if (variant === 'preview' && resolved.beat.type === 'phone' && resolved.beat.device.kind === 'webgl3d') continue;
            const layer: LayerId = variant === 'preview' && resolved.beat.type === 'scene' ? 'bubbles' : 'combined';
            const transparent = layer !== 'combined';
            const pageParams = { project: projectUrl, format: formatId, layer, locale, frameSources: frameSourcesUrl, beats: opts.beatIds };
            const editorUrl = new URL(renderPageUrl(baseUrl, pageParams));
            editorUrl.pathname = '/dev/ui-parity.html';
            editorUrl.searchParams.set('mode', mode);
            for (const [key, value] of Object.entries({ ...config.editorParams, ...opts.editorParams })) {
              editorUrl.searchParams.set(key, value);
            }

            const renderKey = `${layer}_${formatId}_f${frame}`;
            const renderFile = path.join(outDir, 'render', `${renderKey}.png`);
            let renderPng = renderCaptures.get(renderKey);
            await show(renderPage, renderPageUrl(baseUrl, pageParams), transparent, loaded);
            await renderPage.setFrame(frame);
            if (!renderPng) {
              renderPng = await renderPage.capture('png');
              renderCaptures.set(renderKey, renderPng);
              await writeFile(renderFile, renderPng);
            }
            const renderStyles = await renderPage.page.evaluate(collectStyles);

            await show(editorPage, editorUrl.toString(), transparent, loaded);
            await editorPage.setFrame(frame);
            const editorPng = await editorPage.capture('png');
            const editorFile = path.join(outDir, variant, `${formatId}_f${frame}_editor.png`);
            await writeFile(editorFile, editorPng);
            const editorStyles = await editorPage.page.evaluate(collectStyles);
            report.host[`${variant} ${formatId}`] ??= await editorPage.page.evaluate(hostStyles, HOST_PROPERTIES);

            const { diff, heatmap } = diffPng(renderPng, editorPng);
            const styleDiffs = compareStyles(renderStyles, editorStyles);
            let diffFile: string | undefined;
            if (heatmap) {
              diffFile = path.join(outDir, variant, `${formatId}_f${frame}_diff.png`);
              await writeFile(diffFile, heatmap);
            }
            const pass = styleDiffs.length === 0 && diff.maxDelta <= config.maxDelta;
            if (!pass && !config.control) report.ok = false;
            report.comparisons.push({
              variant,
              format: formatId,
              frame,
              beatId: resolved.beat.id,
              layer,
              mode,
              pixels: diff,
              styleDiffs,
              pass,
              control: Boolean(config.control),
              files: { render: renderFile, editor: editorFile, diff: diffFile },
            });
            log(
              `${variant.padEnd(8)} ${formatId.padEnd(4)} f${String(frame).padEnd(4)} ${resolved.beat.id.padEnd(13)} ${layer.padEnd(8)} ` +
                `${diff.changed} px differ (max delta ${diff.maxDelta}), ${styleDiffs.length} style diffs` +
                (config.control ? '' : pass ? '' : '  FAIL'),
            );
          }
        }
        if (opts.baselineDir) {
          for (const [key, png] of renderCaptures) {
            const [layer, , frame] = key.split('_');
            const file = path.join(opts.baselineDir, `${layer}_${formatId}_${locale}_${frame}.png`);
            const previous = await readFile(file).catch(() => undefined);
            if (!previous) {
              report.baseline.push({ file, missing: true });
              continue;
            }
            const { diff } = diffPng(previous, png);
            if (diff.changed) report.ok = false;
            report.baseline.push({ file, pixels: diff });
          }
        }
      } finally {
        await renderContext.close().catch(() => undefined);
        await editorContext.close().catch(() => undefined);
      }
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
    if (server && !opts.port) await rm(cacheDir, { recursive: true, force: true }).catch(() => undefined);
  }
  await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}
