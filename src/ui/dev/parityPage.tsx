// Editor-environment twin of render.html for the CSS isolation check (src/ui/dev/parity.ts):
//   /dev/ui-parity.html?project=/projects/<file>.muse.json&format=9x16&layer=combined&locale=en-US
//     [&frameSources=/cache/…json] [&beats=a,b] [&mode=render] [&hostile=1] [&css=unscoped] [&unpinned=1]
// Loads src/ui/editor.css with `editor-ui` on <body> and on a wrapper div, under the editor's dark color scheme, and
// mounts <Composition/> at 1:1 at the page origin, in preview mode by default (mode=render takes videos from
// extracted frames, as render.html does). hostile=1 puts typography on the wrapper that the composition must ignore.
// Negative controls: css=unscoped swaps in the stock global Tailwind/shadcn CSS (src/ui/dev/unscoped.css);
// unpinned=1 strips the composition root's inherited-property reset and lang, as before it existed.
// Exposes render.html's window.__museRender API, so the same capture code drives both pages.
import '../editor.css';
import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Composition } from '../../compositions/Composition';
import { layerVisibility, type FrameSourceMap, type LayerId } from '../../engine/contracts';
import { FORMAT_IDS, getFormat } from '../../engine/formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue, type RenderMode } from '../../engine/FrameContext';
import { localeSampleText } from '../../engine/locale';
import { takeMediaErrors } from '../../engine/media/mediaErrors';
import { pendingLabels, waitUntilReady } from '../../engine/readiness';
import { parseProject, type FormatId } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import type { MuseRenderApi, RenderDiagnostics, RenderInfo } from '../../render-page/main';
import { loadFonts } from '../../styles/fonts';

const FRAME_TIMEOUT_MS = 30_000;
const MAX_SETTLE_ROUNDS = 10;
const LAYERS: LayerId[] = ['phone', 'bubbles', 'combined'];

/** Sets every inherited property Composition.tsx pins (plus a propagating underline) on the composition's ancestors. */
const HOSTILE_CLASSES =
  'text-[11px] leading-loose tracking-widest font-black italic font-stretch-condensed tabular-nums slashed-zero ' +
  'uppercase text-center indent-8 text-shadow-lg whitespace-pre break-all wrap-anywhere hyphens-auto ' +
  'underline decoration-wavy underline-offset-8 antialiased text-red-500 list-inside list-decimal ' +
  'border-collapse border-spacing-4 caption-bottom fill-red-500 stroke-blue-500 stroke-2 cursor-crosshair select-none';

const HOSTILE_STYLE: CSSProperties = {
  direction: 'rtl',
  writingMode: 'vertical-rl',
  fontVariantCaps: 'all-small-caps',
  fontVariantLigatures: 'none',
  fontFeatureSettings: '"ss01", "zero"',
  fontVariationSettings: '"wght" 900',
  textRendering: 'geometricPrecision',
  textSizeAdjust: '150%',
  wordSpacing: '0.5em',
  textWrapStyle: 'balance',
  WebkitTextFillColor: 'rgb(0, 160, 0)',
  tabSize: 2,
  listStyleImage: 'linear-gradient(red, blue)',
};

interface PageParams {
  projectUrl: string;
  format: FormatId;
  layer: LayerId;
  locale: string | null;
  frameSourcesUrl: string | null;
  beatIds?: string[];
  mode: RenderMode;
  hostile: boolean;
  css: 'editor' | 'unscoped';
  unpinned: boolean;
  decodeEarly: boolean;
}

function readParams(): PageParams {
  const params = new URLSearchParams(window.location.search);
  const projectUrl = params.get('project');
  if (!projectUrl) throw new Error('ui-parity.html needs ?project=/projects/<file>.muse.json');
  const format = (params.get('format') ?? '9x16') as FormatId;
  if (!FORMAT_IDS.includes(format)) throw new Error(`Unknown format "${format}" (use ${FORMAT_IDS.join(', ')})`);
  const layer = (params.get('layer') ?? 'combined') as LayerId;
  if (!LAYERS.includes(layer)) throw new Error(`Unknown layer "${layer}" (use ${LAYERS.join(', ')})`);
  const beatIds = params
    .get('beats')
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return {
    projectUrl,
    format,
    layer,
    locale: params.get('locale'),
    frameSourcesUrl: params.get('frameSources'),
    beatIds,
    mode: params.get('mode') === 'render' ? 'render' : 'preview',
    hostile: params.get('hostile') === '1',
    css: params.get('css') === 'unscoped' ? 'unscoped' : 'editor',
    unpinned: params.get('unpinned') === '1',
    decodeEarly: params.get('decodeEarly') === '1',
  };
}

const params = readParams();
const transparent = params.layer !== 'combined';
const container = document.getElementById('root');
if (!container) throw new Error('ui-parity.html is missing #root');
const host: HTMLElement = container;
if (transparent) document.body.style.background = 'transparent';
if (params.decodeEarly) {
  // What render mode's useImageReady does in a layout effect: ask for the decode before the image first paints.
  new MutationObserver((records) => {
    for (const record of records) {
      const images = record.target instanceof HTMLImageElement ? [record.target] : [];
      for (const node of record.addedNodes) {
        if (node instanceof HTMLImageElement) images.push(node);
        else if (node instanceof Element) images.push(...node.querySelectorAll('img'));
      }
      for (const img of images) img.decode().catch(() => undefined);
    }
  }).observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
}

let crash: Error | undefined;
const root = createRoot(host, {
  onUncaughtError: (error) => {
    crash ??= error instanceof Error ? error : new Error(String(error));
  },
});

let state: { base: Omit<FrameContextValue, 'frame'>; info: RenderInfo } | undefined;
let initializing: Promise<RenderInfo> | undefined;

function EditorHost({ value }: { value: FrameContextValue }) {
  const { width, height } = value.format;
  return (
    <div
      className={params.hostile ? `editor-ui ${HOSTILE_CLASSES}` : 'editor-ui'}
      lang={params.hostile ? 'ar' : undefined}
      style={{ minHeight: '100vh', ...(transparent ? { background: 'transparent' } : null), ...(params.hostile ? HOSTILE_STYLE : null) }}
    >
      {/* White behind a combined frame, like render.html's default page background; overlays stay transparent. */}
      <div style={{ position: 'absolute', left: 0, top: 0, width, height, background: transparent ? 'transparent' : '#fff' }}>
        <FrameContext.Provider value={value}>
          <Composition />
        </FrameContext.Provider>
      </div>
    </div>
  );
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`GET ${url} → ${response.status}`);
  return response.json();
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function imageSettled(img: HTMLImageElement): Promise<void> {
  if (img.complete) return img.decode().catch(() => undefined);
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  });
}

/** Replaces the editor stylesheet Vite injected for the import above with the unscoped control stylesheet. */
function swapInUnscopedStylesheet(): Promise<void> {
  for (const style of document.querySelectorAll('style[data-vite-dev-id$="/src/ui/editor.css"]')) style.remove();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/src/ui/dev/unscoped.css';
  const loaded = new Promise<void>((resolve, reject) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => reject(new Error(`${link.href} failed to load`)), { once: true });
  });
  document.head.append(link);
  return loaded;
}

/** React only writes style properties that change, so the stripped ones stay stripped on later frames. */
function unpinCompositionRoot(): void {
  const el = host.querySelector<HTMLElement>('[data-muse-composition]');
  if (!el) return;
  el.removeAttribute('lang');
  for (const name of Array.from(el.style)) {
    if (!/^(position|width|height|overflow|background|font-family)/.test(name)) el.style.removeProperty(name);
  }
}

async function load(): Promise<RenderInfo> {
  if (params.css === 'unscoped') await swapInUnscopedStylesheet();
  const [project, frameSources] = await Promise.all([
    fetchJson(params.projectUrl).then(parseProject),
    params.frameSourcesUrl ? (fetchJson(params.frameSourcesUrl) as Promise<FrameSourceMap>) : Promise.resolve(undefined),
  ]);
  // Unlike render.html this page leaves <html lang="en"> alone, as the editor does; the composition sets its own.
  const locale = params.locale || project.defaultLocale;
  const fonts = await loadFonts({ text: localeSampleText(project, locale) });
  const format = getFormat(params.format);
  const timeline = buildTimeline(project, params.beatIds?.length ? { beatIds: params.beatIds } : undefined);
  state = {
    base: {
      project,
      timeline,
      fps: project.fps,
      format,
      locale,
      mode: params.mode,
      playing: false,
      layers: layerVisibility(params.layer),
      assetUrl: defaultAssetUrl,
      frameSources,
      showPlaceholderLabels: true,
    },
    info: { durationFrames: timeline.durationFrames, fps: project.fps, width: format.width, height: format.height, fonts },
  };
  return state.info;
}

function init(): Promise<RenderInfo> {
  initializing ??= load();
  return initializing;
}

/**
 * Preview mode holds no readiness handles, so besides render.html's checks this waits for images to decode and for
 * the composition's DOM to stop changing (thread and bubble layouts re-measure after fonts load).
 */
async function settle(frame: number): Promise<void> {
  let previous: string | undefined;
  for (let round = 0; round < MAX_SETTLE_ROUNDS; round++) {
    await waitUntilReady(FRAME_TIMEOUT_MS);
    void document.body.getBoundingClientRect();
    await document.fonts.ready;
    await Promise.all(Array.from(host.querySelectorAll('img'), imageSettled));
    await nextAnimationFrame();
    await nextAnimationFrame();
    const snapshot = host.innerHTML;
    if (snapshot === previous && pendingLabels().length === 0) return;
    previous = snapshot;
  }
  throw new Error(`Frame ${frame} never settled; still loading: ${pendingLabels().join(', ') || 'nothing (the DOM kept changing)'}`);
}

async function setFrame(frame: number): Promise<void> {
  if (!state) throw new Error('__museRender.init() must resolve before setFrame()');
  const value: FrameContextValue = { ...state.base, frame };
  flushSync(() => root.render(<EditorHost value={value} />));
  if (params.unpinned) unpinCompositionRoot();
  await settle(frame);
  if (crash) throw new Error(`The composition crashed rendering frame ${frame}: ${crash.message}`);
  const missing = takeMediaErrors().filter((error) => error.kind === 'frame-source');
  if (missing.length) throw new Error(`Frame ${frame} is missing extracted video frames: ${missing.map((e) => e.label).join(', ')}`);
}

async function diagnostics(): Promise<RenderDiagnostics> {
  return { fonts: state?.info.fonts ?? [], mediaErrors: [] };
}

const api: MuseRenderApi = { init, setFrame, diagnostics };
window.__museRender = api;
