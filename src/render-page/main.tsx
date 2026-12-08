import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Composition } from '../compositions/Composition';
import { layerVisibility, type BubbleBox, type FontStatus, type FrameSourceMap, type LayerId } from '../engine/contracts';
import { FORMAT_IDS, getFormat } from '../engine/formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue } from '../engine/FrameContext';
import { localeSampleText } from '../engine/locale';
import { takeMediaErrors } from '../engine/media/mediaErrors';
import { pendingLabels, waitUntilReady } from '../engine/readiness';
import { parseProject, type FormatId } from '../engine/schema';
import { buildTimeline } from '../engine/timeline';
import { PlatformOverlay } from '../overlays/platform/PlatformOverlay';
import { PLATFORM_IDS, isPlatformId, type PlatformId } from '../overlays/platform/platforms';
import { loadFonts } from '../styles/fonts';
import { langAttr } from '../styles/text';
import { measureBubbleBoxes } from './diagnostics';

export interface RenderInfo {
  durationFrames: number;
  fps: number;
  width: number;
  height: number;
  fonts: FontStatus[];
  /** Platform UI drawn over every frame for review MP4s (reviewOverlay param); null or absent otherwise. */
  reviewOverlay?: PlatformId | null;
  /** Whether PLACEHOLDER pills are drawn (placeholderLabels=1); hidden by default. */
  placeholderLabels?: boolean;
}

export interface RenderDiagnostics {
  fonts: FontStatus[];
  /** Scene bubble boxes for validate(); undefined if measuring timed out. */
  bubbleBoxes?: BubbleBox[];
  /** Non-fatal media failures (e.g. an image asset that didn't load), deduplicated. */
  mediaErrors: string[];
}

export interface MuseRenderApi {
  /** Loads the project, frame sources, and fonts (including the locale's glyphs). Idempotent. */
  init(): Promise<RenderInfo>;
  /**
   * Renders timeline time `frame` (fractional values are motion-blur sub-frames), then waits for readiness, fonts,
   * and two animation frames. Rejects on a crash, a hang, or a missing video frame.
   */
  setFrame(frame: number): Promise<void>;
  /** Fonts, soft media errors, and (unless `bubbleBoxes: false`) measured bubble boxes, for the export manifest. */
  diagnostics(opts?: { bubbleBoxes?: boolean }): Promise<RenderDiagnostics>;
}

declare global {
  interface Window { __museRender: MuseRenderApi }
}

const LAYERS: LayerId[] = ['phone', 'bubbles', 'combined'];
const FRAME_TIMEOUT_MS = 30_000;
const MAX_SETTLE_ROUNDS = 6;
/** Review overlays mock 9:16 players over the full picture, so they only apply to this layer and format. */
const REVIEW_LAYER: LayerId = 'combined';
const REVIEW_FORMAT: FormatId = '9x16';

interface RenderState {
  base: Omit<FrameContextValue, 'frame'>;
  info: RenderInfo;
}

const container = document.getElementById('root');
if (!container) throw new Error('render.html is missing #root');

let crash: Error | undefined;
const softErrors = new Set<string>();
const root = createRoot(container, {
  // Without this an exception would unmount the composition and every later frame would capture blank.
  onUncaughtError: (error) => {
    crash ??= error instanceof Error ? error : new Error(String(error));
    console.error('[render] composition crashed:', error);
  },
  onCaughtError: (error) => {
    softErrors.add(`A component failed and was replaced by an error boundary: ${error instanceof Error ? error.message : String(error)}`);
  },
});

let state: RenderState | undefined;
let initializing: Promise<RenderInfo> | undefined;

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`GET ${url} → ${response.status}`);
  return response.json();
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function readParams() {
  const params = new URLSearchParams(window.location.search);
  const projectUrl = params.get('project');
  if (!projectUrl) throw new Error('render.html needs ?project=/projects/<file>.muse.json');
  const format = (params.get('format') ?? '9x16') as FormatId;
  if (!FORMAT_IDS.includes(format)) throw new Error(`Unknown format "${format}" (use ${FORMAT_IDS.join(', ')})`);
  const layer = (params.get('layer') ?? 'combined') as LayerId;
  if (!LAYERS.includes(layer)) throw new Error(`Unknown layer "${layer}" (use ${LAYERS.join(', ')})`);
  const beatIds = params
    .get('beats')
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  const review = params.get('reviewOverlay');
  let reviewOverlay: PlatformId | null = null;
  if (review) {
    if (!isPlatformId(review)) throw new Error(`Unknown reviewOverlay "${review}" (use ${PLATFORM_IDS.join(', ')})`);
    if (layer !== REVIEW_LAYER || format !== REVIEW_FORMAT) {
      throw new Error(`reviewOverlay only applies to layer=${REVIEW_LAYER} and format=${REVIEW_FORMAT} (got layer=${layer}, format=${format})`);
    }
    reviewOverlay = review;
  }
  const placeholderLabels = ['1', 'true'].includes(params.get('placeholderLabels') ?? '');
  return { projectUrl, format, layer, locale: params.get('locale'), frameSourcesUrl: params.get('frameSources'), beatIds, reviewOverlay, placeholderLabels };
}

async function load(): Promise<RenderInfo> {
  const params = readParams();
  const [project, frameSources] = await Promise.all([
    fetchJson(params.projectUrl).then(parseProject),
    params.frameSourcesUrl ? (fetchJson(params.frameSourcesUrl) as Promise<FrameSourceMap>) : Promise.resolve(undefined),
  ]);
  const locale = params.locale || project.defaultLocale;
  document.documentElement.lang = langAttr(locale);
  // Every glyph the locale can show, so unicode-range subsets (Noto Sans JP) are ready before frame 0.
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
      mode: 'render',
      playing: false,
      layers: layerVisibility(params.layer),
      assetUrl: defaultAssetUrl,
      frameSources,
      // Pills stay out of deliverables unless asked for; the export manifest still lists every placeholder.
      showPlaceholderLabels: params.placeholderLabels,
    },
    info: {
      durationFrames: timeline.durationFrames,
      fps: project.fps,
      width: format.width,
      height: format.height,
      fonts,
      reviewOverlay: params.reviewOverlay,
      placeholderLabels: params.placeholderLabels,
    },
  };
  return state.info;
}

/** Platform UI for review MP4s, layered over the composition root (never inside it). */
function ReviewOverlay(props: { platform: PlatformId; frame: number; durationFrames: number; width: number; height: number }) {
  const progress = props.durationFrames > 1 ? props.frame / (props.durationFrames - 1) : 0;
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: props.width, height: props.height, pointerEvents: 'none' }}>
      <PlatformOverlay platform={props.platform} progress={progress} label />
    </div>
  );
}

function init(): Promise<RenderInfo> {
  initializing ??= load();
  return initializing;
}

function checkCrash(frame: number): void {
  if (crash) throw new Error(`The composition crashed rendering frame ${frame}: ${crash.message}`);
}

/** Waits until nothing is loading and two frames have painted; repeats if something started loading meanwhile. */
async function settle(frame: number): Promise<void> {
  for (let round = 1; ; round++) {
    try {
      await waitUntilReady(FRAME_TIMEOUT_MS);
    } catch (err) {
      throw new Error(`Frame ${frame}: ${err instanceof Error ? err.message : String(err)}`);
    }
    // Style + layout first so newly needed font subsets start loading before fonts.ready is checked.
    void document.body.getBoundingClientRect();
    await document.fonts.ready;
    await nextAnimationFrame();
    await nextAnimationFrame();
    if (pendingLabels().length === 0) return;
    if (round >= MAX_SETTLE_ROUNDS) throw new Error(`Frame ${frame} never settled; still loading: ${pendingLabels().join(', ')}`);
  }
}

async function setFrame(frame: number): Promise<void> {
  if (!state) throw new Error('__museRender.init() must resolve before setFrame()');
  if (!Number.isFinite(frame) || frame < 0) throw new Error(`setFrame expects a frame number >= 0, got ${frame}`);
  checkCrash(frame);
  const value: FrameContextValue = { ...state.base, frame };
  const { info } = state;
  flushSync(() => {
    root.render(
      <FrameContext.Provider value={value}>
        <Composition />
        {info.reviewOverlay ? (
          <ReviewOverlay platform={info.reviewOverlay} frame={frame} durationFrames={info.durationFrames} width={info.width} height={info.height} />
        ) : null}
      </FrameContext.Provider>,
    );
  });
  checkCrash(frame);
  await settle(frame);
  checkCrash(frame);

  const missingFrames: string[] = [];
  for (const error of takeMediaErrors()) {
    if (error.kind === 'frame-source') missingFrames.push(`${error.label} (${error.src})`);
    else softErrors.add(`${error.label} failed to load (${error.src})`);
  }
  if (missingFrames.length) throw new Error(`Frame ${frame} is missing extracted video frames: ${missingFrames.join(', ')}`);
}

async function diagnostics(opts: { bubbleBoxes?: boolean } = {}): Promise<RenderDiagnostics> {
  if (!state) throw new Error('__museRender.init() must resolve before diagnostics()');
  const { project, format, locale } = state.base;
  const bubbleBoxes = opts.bubbleBoxes === false ? undefined : await measureBubbleBoxes(project, format.id, locale).catch(() => undefined);
  return { fonts: state.info.fonts, bubbleBoxes, mediaErrors: [...softErrors] };
}

window.__museRender = { init, setFrame, diagnostics };
