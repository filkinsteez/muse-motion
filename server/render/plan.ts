import type { Beat, FormatId, Frame, Locale, Project } from '../../src/engine/schema';
import type { LayerId, RenderJobSpec } from '../../src/engine/contracts';
import { FORMAT_IDS } from '../../src/engine/formats';
import { deviceOverlaysAt, type ResolvedBeat, type Timeline } from '../../src/engine/timeline';
import { PLATFORM_IDS, isPlatformId, type PlatformId } from '../../src/overlays/platform/platforms';
import { resolveMotionBlur, type MotionBlurSettings } from './motionBlur';

export const LAYER_IDS: readonly LayerId[] = ['phone', 'bubbles', 'combined'];
export const DEFAULT_CONCURRENCY = 4;
export const MAX_CONCURRENCY = 16;

/** The only output that gets review copies: platform UI mocks cover the full 9:16 picture. */
export const REVIEW_LAYER: LayerId = 'combined';
export const REVIEW_FORMAT: FormatId = '9x16';

/** A render job, optionally with review-only copies of the combined 9x16 output that have platform UI burned in. */
export interface RenderJobRequest extends RenderJobSpec {
  reviewOverlays?: PlatformId[];
  score?: boolean;
}

export function reviewAppliesTo(layer: LayerId, format: FormatId): boolean {
  return layer === REVIEW_LAYER && format === REVIEW_FORMAT;
}

/** `<name>_REVIEW-<platform>`, the file stem of a review copy, next to the output it copies. */
export function reviewOutputName(name: string, platform: PlatformId): string {
  return `${name}_REVIEW-${platform}`;
}

export function isOverlayLayer(layer: LayerId): boolean {
  return layer !== 'combined';
}

/** Whether `layer` can draw anything during `beat` (beats are hard cuts, so only the active beat renders). */
export function layerCanShow(layer: LayerId, beat: Beat): boolean {
  switch (layer) {
    case 'phone':
      return beat.type === 'phone' || (beat.type === 'card' && Boolean(beat.phone));
    case 'bubbles':
      return beat.type === 'scene';
    case 'combined':
      return true;
    default: {
      const unreachable: never = layer;
      throw new Error(`Unknown layer: ${String(unreachable)}`);
    }
  }
}

export interface ResolvedOutputs {
  pngSequence: boolean;
  prores: boolean;
  mp4: boolean;
  stills: Frame[];
}

export interface ResolvedJobSpec {
  formats: FormatId[];
  layers: LayerId[];
  locales: Locale[];
  outputs: ResolvedOutputs;
  beatIds?: string[];
  frameRange?: [Frame, Frame];
  includePlateAudio: boolean;
  score: boolean;
  concurrency: number;
  /** Platforms whose UI is burned into review copies of the combined 9x16 output. */
  reviewOverlays: PlatformId[];
  motionBlur: MotionBlurSettings;
  /** Draw PLACEHOLDER pills into frames (off by default; manifests report placeholders either way). */
  showPlaceholderLabels: boolean;
}

function uniq<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function isFrame(value: unknown): value is Frame {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Validates a job spec against the project and fills defaults. Throws user-facing errors. */
export function resolveJobSpec(spec: RenderJobRequest, project: Project): ResolvedJobSpec {
  const formats = uniq(spec.formats ?? []);
  if (!formats.length) throw new Error(`No formats requested. Use one or more of: ${FORMAT_IDS.join(', ')}.`);
  const unknownFormats = formats.filter((f) => !FORMAT_IDS.includes(f));
  if (unknownFormats.length) {
    throw new Error(`Unknown format${unknownFormats.length > 1 ? 's' : ''} ${unknownFormats.join(', ')}. Use: ${FORMAT_IDS.join(', ')}.`);
  }

  const layers = uniq(spec.layers ?? []);
  if (!layers.length) throw new Error(`No layers requested. Use one or more of: ${LAYER_IDS.join(', ')}.`);
  const unknownLayers = layers.filter((l) => !LAYER_IDS.includes(l));
  if (unknownLayers.length) {
    throw new Error(`Unknown layer${unknownLayers.length > 1 ? 's' : ''} ${unknownLayers.join(', ')}. Use: ${LAYER_IDS.join(', ')}.`);
  }

  const locales = uniq(spec.locales ?? []);
  if (!locales.length) throw new Error('No locales requested.');
  const known = new Set([project.defaultLocale, ...Object.keys(project.locales ?? {})]);
  const unknownLocales = locales.filter((l) => !known.has(l));
  if (unknownLocales.length) {
    throw new Error(
      `Locale ${unknownLocales.join(', ')} ${unknownLocales.length > 1 ? 'are' : 'is'} not in project "${project.id}" (available: ${[...known].join(', ')}).`,
    );
  }

  let beatIds: string[] | undefined;
  if (spec.beatIds?.length) {
    beatIds = uniq(spec.beatIds);
    const ids = new Set(project.beats.map((b) => b.id));
    const unknownBeats = beatIds.filter((id) => !ids.has(id));
    if (unknownBeats.length) {
      throw new Error(`Unknown beat id${unknownBeats.length > 1 ? 's' : ''} ${unknownBeats.join(', ')} (project has: ${[...ids].join(', ')}).`);
    }
  }

  let frameRange: [Frame, Frame] | undefined;
  if (spec.frameRange) {
    const [start, end] = spec.frameRange;
    if (!isFrame(start) || !isFrame(end) || end <= start) {
      throw new Error(`Invalid frame range ${start}-${end}: expected integers with 0 <= start < end (end is exclusive).`);
    }
    frameRange = [start, end];
  }

  const stills = uniq(spec.outputs?.stills ?? []).sort((a, b) => a - b);
  const badStills = stills.filter((f) => !isFrame(f));
  if (badStills.length) throw new Error(`Invalid still frame${badStills.length > 1 ? 's' : ''}: ${badStills.join(', ')}.`);

  const outputs: ResolvedOutputs = {
    pngSequence: spec.outputs?.pngSequence ?? true,
    prores: spec.outputs?.prores ?? true,
    mp4: spec.outputs?.mp4 ?? true,
    stills,
  };

  if (spec.score && (!outputs.mp4 || !layers.includes('combined'))) {
    throw new Error('--score requires a combined MP4. Include --layers combined and enable MP4 output.');
  }
  const requested = spec.concurrency ?? DEFAULT_CONCURRENCY;
  if (!Number.isFinite(requested) || requested < 1) throw new Error(`Invalid concurrency ${requested}: expected 1 or more.`);
  const concurrency = Math.min(MAX_CONCURRENCY, Math.floor(requested));

  const reviewOverlays = uniq(spec.reviewOverlays ?? []);
  const unknownPlatforms = reviewOverlays.filter((p) => !isPlatformId(p));
  if (unknownPlatforms.length) {
    throw new Error(`Unknown review overlay ${unknownPlatforms.join(', ')}. Use: ${PLATFORM_IDS.join(', ')}.`);
  }
  if (reviewOverlays.length && !(formats.includes(REVIEW_FORMAT) && layers.includes(REVIEW_LAYER))) {
    throw new Error(
      `Review overlays only apply to the ${REVIEW_LAYER} ${REVIEW_FORMAT} output; include format ${REVIEW_FORMAT} and layer ${REVIEW_LAYER} (got formats ${formats.join(', ')}; layers ${layers.join(', ')}).`,
    );
  }

  return {
    formats,
    layers,
    locales,
    outputs,
    beatIds,
    frameRange,
    includePlateAudio: spec.includePlateAudio ?? false,
    score: spec.score ?? false,
    concurrency,
    reviewOverlays,
    motionBlur: resolveMotionBlur(spec.motionBlur),
    showPlaceholderLabels: spec.showPlaceholderLabels ?? false,
  };
}

/** Clamps the requested range to the timeline. Throws when nothing is left to render. */
export function resolveFrameRange(timeline: Timeline, requested?: [Frame, Frame]): [Frame, Frame] {
  const total = timeline.durationFrames;
  if (total <= 0) throw new Error('The timeline is empty: no enabled beats (or the --beats selection has no frames).');
  if (!requested) return [0, total];
  const start = Math.max(0, requested[0]);
  const end = Math.min(total, requested[1]);
  if (end <= start) {
    throw new Error(`Frame range ${requested[0]}-${requested[1]} is outside the ${total}-frame timeline (valid: 0-${total}).`);
  }
  return [start, end];
}

export function beatAtFrame(timeline: Timeline, frame: Frame): ResolvedBeat | undefined {
  return timeline.beats.find((rb) => frame >= rb.start && frame < rb.end);
}

export interface LayerFramePlan {
  range: [Frame, Frame];
  /** Whether this layer produces a full frame sequence (PNG/ProRes for overlays, MP4 for combined). */
  sequence: boolean;
  /** Frames to screenshot. */
  capture: Frame[];
  /** Overlay frames where the layer has nothing to draw; they reuse one transparent PNG. */
  empty: Frame[];
  /** Still frames inside the range. */
  stills: Frame[];
}

export function planLayerFrames(timeline: Timeline, layer: LayerId, range: [Frame, Frame], outputs: ResolvedOutputs): LayerFramePlan {
  const overlay = isOverlayLayer(layer);
  const sequence = overlay ? outputs.pngSequence || outputs.prores : outputs.mp4;
  const stills = outputs.stills.filter((f) => f >= range[0] && f < range[1]);
  const frames: Frame[] = [];
  if (sequence) {
    for (let f = range[0]; f < range[1]; f++) frames.push(f);
  } else {
    frames.push(...stills);
  }
  const capture: Frame[] = [];
  const empty: Frame[] = [];
  for (const frame of frames) {
    const active = beatAtFrame(timeline, frame);
    const hasDeviceOverlay = layer === 'phone' && deviceOverlaysAt(timeline, frame).length > 0;
    if (hasDeviceOverlay || (active && layerCanShow(layer, active.beat))) capture.push(frame);
    else if (overlay) empty.push(frame);
    else capture.push(frame);
  }
  return { range, sequence, capture, empty, stills };
}

/** Splits frames into contiguous chunks for work-stealing across pages. */
export function chunkFrames(frames: readonly Frame[], workers: number): Frame[][] {
  if (!frames.length) return [];
  const size = Math.max(1, Math.min(12, Math.ceil(frames.length / Math.max(1, workers * 4))));
  const chunks: Frame[][] = [];
  for (let i = 0; i < frames.length; i += size) chunks.push(frames.slice(i, i + size));
  return chunks;
}
