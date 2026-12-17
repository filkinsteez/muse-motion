import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { Browser } from 'playwright';
import type { FontStatus, FrameSourceMap, LayerId, RenderJobSpec, RenderProgress, RenderResult, Warning } from '../../src/engine/contracts';
import { getFormat, type FormatSpec } from '../../src/engine/formats';
import { parseProject, type Frame, type Locale, type Project } from '../../src/engine/schema';
import { buildTimeline, getAsset, resolveScenePlate, type Timeline } from '../../src/engine/timeline';
import { validate } from '../../src/engine/validate';
import { PLATFORM_LABELS, PLATFORM_SAFE_ZONES, type PlatformId } from '../../src/overlays/platform/platforms';
import { probeMedia } from '../media/ffmpeg';
import { renderScore, type RenderedScore } from '../audio/renderScore';
import { ensureFrameSources } from '../media/frames';
import { RenderCancelledError, errorMessage, isAbortError, linkedAbortController, throwIfAborted } from './abort';
import { BlendQueue, createBlender, type Blender } from './blendPool';
import { PagePool, forEachFrameOnPages, isTransientPageError, launchBrowser, renderPageUrl, type RenderDiagnostics, type RenderPage } from './browser';
import { MP4_SETTINGS, PRORES_SETTINGS, encodeMp4, encodeProres, linkOrCopy, pngFramesToJpeg, writeTransparentPng, type AudioClip } from './encode';
import { imageSize } from './images';
import {
  MANIFEST_VERSION,
  collectAssetUses,
  manifestAssets,
  manifestBeats,
  placeholderReport,
  statAssetFiles,
  writeManifest,
  type AssetFileInfo,
  type AssetUse,
  type ManifestMotionBlur,
  type ManifestOutputs,
  type ManifestReviewCopy,
  type RenderManifest,
} from './manifest';
import {
  MAX_ADAPTIVE_SAMPLES,
  MAX_SUBFRAME_STEP_PX,
  motionSpans,
  movingFrames,
  samplesForFrame,
  shutterBounds,
  shutterSamples,
  type MotionSpan,
} from './motionBlur';
import { REPO_ROOT, frameFileName, framePattern, outputName, repoRelative, repoUrlPath, resolveRepoPath, safeNamePart, smpteTimecode, timestampDirName } from './paths';
import {
  isOverlayLayer,
  layerCanShow,
  planLayerFrames,
  resolveFrameRange,
  resolveJobSpec,
  reviewAppliesTo,
  reviewOutputName,
  type LayerFramePlan,
  type RenderJobRequest,
  type ResolvedJobSpec,
} from './plan';
import { startStaticRenderServer } from './staticServer';
import { startRenderServer, type RenderServer } from './viteServer';

/** RenderProgress, plus the platform when a capture or encode is for a review copy. */
export type RenderJobProgress = RenderProgress & { review?: PlatformId };

const REVIEW_NOTE =
  'Review copies have a mock of the platform player UI (generic shapes, placeholder text) burned in, so stakeholders can judge placement under app chrome. Never deliver or post them; the deliverable is outputs.mp4.';

export interface RenderJobOptions {
  jobId?: string;
  /** A running Vite server (repo root = web root). Default: MUSE_RENDER_URL, else a private server on a free port. */
  baseUrl?: string;
  signal?: AbortSignal;
}

const PROGRESS_INTERVAL_MS = 150;
const JPEG_QUALITY = 95;

interface JobContext {
  jobId: string;
  project: Project;
  projectAbs: string;
  projectSha256: string;
  timeline: Timeline;
  range: [Frame, Frame];
  spec: ResolvedJobSpec;
  outputDir: string;
  jobDir: string;
  baseUrl: string;
  projectUrl: string;
  frameSourcesUrl: string;
  assetUses: AssetUse[];
  assetFiles: Map<string, AssetFileInfo>;
  audio: AudioClip[];
  scores: Map<Locale, RenderedScore>;
  /** Shutter blends for motion-blurred frames; absent when blur is off or nothing moves. */
  blends: BlendQueue | undefined;
  signal: AbortSignal | undefined;
  emit: (p: Omit<RenderJobProgress, 'jobId'>) => void;
}

/** Frames of one capture pass and where they go. */
interface CaptureTarget {
  /** File stem. */
  name: string;
  /** Overlays keep alpha and are PNG; combined frames are JPEG (blurred ones pass through PNG first). */
  overlay: boolean;
  /** Where the sequence goes; overlays always write it (their stills are copied from it). Absent for stills-only combined passes. */
  sequenceDir: string | undefined;
  /** Combined passes write PNG stills of these frames themselves. */
  stills: Set<Frame>;
  stillsDir: string;
  /** Combined: blurred frames as PNG until they're converted to JPEG. */
  blurDir: string;
}

interface CaptureStats {
  blurred: Frame[];
  subframeCaptures: number;
  /** Most sub-frames any one frame used (fast phone moves get more than the base count). */
  maxSamples: number;
}

interface OutputJob {
  layer: LayerId;
  format: FormatSpec;
  locale: Locale;
  name: string;
  dir: string;
  plan: LayerFramePlan;
}

interface OutputResult {
  outputs: string[];
  manifest: string;
}

interface ReviewCapture {
  platform: PlatformId;
  name: string;
  /** JPEG sequence for the review MP4; unused when only stills were rendered. */
  tempDir: string;
  stills: string[];
}

/** Runs encodes one at a time in the background so the next output can capture meanwhile. */
class EncodeQueue {
  private tail: Promise<void> = Promise.resolve();
  private failure: unknown;
  private readonly controller: AbortController;

  constructor(signal: AbortSignal | undefined) {
    this.controller = linkedAbortController(signal);
  }

  push(task: (signal: AbortSignal) => Promise<void>): void {
    this.tail = this.tail.then(async () => {
      if (this.failure !== undefined || this.controller.signal.aborted) return;
      try {
        await task(this.controller.signal);
      } catch (err) {
        this.failure ??= err;
      }
    });
  }

  throwIfFailed(): void {
    if (this.failure !== undefined) throw this.failure;
  }

  async drain(): Promise<void> {
    await this.tail;
    this.throwIfFailed();
  }

  async abort(): Promise<void> {
    this.controller.abort();
    await this.tail;
  }
}

async function uniqueDir(base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
}

async function loadProject(projectPath: string): Promise<{ project: Project; abs: string; bytes: Buffer }> {
  const abs = resolveRepoPath(projectPath);
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(abs);
  } catch {
    throw new Error(`Project file not found: ${projectPath}`);
  }
  try {
    return { project: parseProject(JSON.parse(bytes.toString('utf8'))), abs, bytes };
  } catch (err) {
    throw new Error(`Can't load ${repoRelative(abs)}: ${errorMessage(err)}`);
  }
}

/** Each scene beat's plate audio placed at the beat's offset in the output. */
async function plateAudioClips(project: Project, timeline: Timeline, range: [Frame, Frame], locale?: Locale): Promise<AudioClip[]> {
  const fps = project.fps;
  const hasAudio = new Map<string, boolean>();
  const clips: AudioClip[] = [];
  for (const rb of timeline.beats) {
    if (rb.beat.type !== 'scene') continue;
    const plate = locale ? resolveScenePlate(rb.beat, locale) : { assetId: rb.beat.plate, trimInFrame: rb.beat.plateTrimInFrame ?? 0 };
    const asset = getAsset(project, plate.assetId);
    if (asset?.kind !== 'video') continue;
    const abs = resolveRepoPath(asset.path);
    if (!hasAudio.has(abs)) hasAudio.set(abs, await probeMedia(abs).then((p) => p.hasAudio, () => false));
    if (!hasAudio.get(abs)) continue;
    const start = Math.max(rb.start, range[0]);
    const end = Math.min(rb.end, range[1]);
    if (end <= start) continue;
    clips.push({ path: abs, sourceStartSec: (plate.trimInFrame + start - rb.start) / fps, durationSec: (end - start) / fps, offsetSec: (start - range[0]) / fps });
  }
  return clips;
}

function videoFrames(plans: LayerFramePlan[][], layers: LayerId[]): Frame[] {
  const frames = new Set<Frame>();
  plans.forEach((byLayer) =>
    byLayer.forEach((plan, i) => {
      // Bubbles never draw video, so their frames don't need extracted plates or screens.
      if (layers[i] !== 'bubbles') plan.capture.forEach((f) => frames.add(f));
    }),
  );
  return [...frames].sort((a, b) => a - b);
}

function sameFrameSize(buf: Buffer, format: FormatSpec): void {
  const size = imageSize(buf);
  if (!size || size.width !== format.width || size.height !== format.height) {
    throw new Error(
      `Screenshots are ${size ? `${size.width}x${size.height}` : 'unreadable'}, expected ${format.width}x${format.height}. Is the render page sized to the viewport?`,
    );
  }
}

/** setFrame + capture, retried once on a fresh page load if the page itself went away (crash, reload). */
async function withPageRetry(page: RenderPage, signal: AbortSignal | undefined, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (err) {
    if (signal?.aborted || !isTransientPageError(err)) throw err;
    await page.reload();
    await work();
  }
}

function computeWarnings(ctx: JobContext, format: FormatSpec, locale: Locale, diagnostics: RenderDiagnostics | undefined): Warning[] {
  let warnings: Warning[];
  try {
    warnings = validate({ project: ctx.project, format: format.id, locale, bubbleBoxes: diagnostics?.bubbleBoxes, fonts: diagnostics?.fonts });
  } catch (err) {
    warnings = [{ id: 'render:validate-failed', severity: 'warning', code: 'missing-asset', message: `validate() failed: ${errorMessage(err)}` }];
  }
  (diagnostics?.mediaErrors ?? []).forEach((message, i) => {
    warnings.push({ id: `render:media:${i}`, severity: 'warning', code: 'missing-asset', message, format: format.id, locale });
  });
  return warnings;
}

interface Validation {
  warnings: Warning[];
  bubbleBoxes: number | null;
}

class OutputRenderer {
  private readonly blanks = new Map<string, Promise<string>>();
  private readonly validations = new Map<string, Validation>();
  /** Output folders not yet finished; removed if the job fails. */
  readonly incomplete = new Set<string>();

  constructor(
    private readonly ctx: JobContext,
    private readonly encodes: EncodeQueue,
    private readonly onResult: (result: OutputResult) => void,
  ) {}

  private blankPng(format: FormatSpec): Promise<string> {
    const key = `${format.width}x${format.height}`;
    let blank = this.blanks.get(key);
    if (!blank) {
      const file = path.join(this.ctx.jobDir, `transparent-${key}.png`);
      blank = writeTransparentPng(file, format.width, format.height).then(() => file);
      this.blanks.set(key, blank);
    }
    return blank;
  }

  /** validate() for a (format, locale), once, using the first loaded page's fonts and measured bubble boxes. */
  private async validationFor(format: FormatSpec, locale: Locale, page: RenderPage | undefined): Promise<Validation> {
    const key = `${format.id}|${locale}`;
    let validation = this.validations.get(key);
    if (!validation && page) {
      const diagnostics = await page.diagnostics();
      validation = { warnings: computeWarnings(this.ctx, format, locale, diagnostics), bubbleBoxes: diagnostics?.bubbleBoxes?.length ?? null };
      this.validations.set(key, validation);
    }
    return validation ?? { warnings: computeWarnings(this.ctx, format, locale, undefined), bubbleBoxes: null };
  }

  private readonly motion = new Map<string, MotionSpan[]>();

  /** Where the layer moves in this locale (cue timing is per locale), and which of `frames` that touches. */
  motionFor(layer: LayerId, locale: Locale, frames: readonly Frame[]): { spans: MotionSpan[]; moving: Set<Frame> } {
    const { ctx } = this;
    const key = `${layer}|${locale}`;
    let spans = this.motion.get(key);
    if (!spans) {
      spans = ctx.spec.motionBlur.enabled ? motionSpans(ctx.project, ctx.timeline, layer, locale) : [];
      this.motion.set(key, spans);
    }
    return { spans, moving: ctx.blends ? movingFrames(ctx.timeline, spans, frames, ctx.spec.motionBlur) : new Set() };
  }

  /**
   * Captures `frames` across the pages. Moving frames render each shutter sub-frame and are averaged off-thread;
   * every other frame is a single screenshot. Combined blurred frames end up as JPEG beside the rest.
   */
  private async captureFrames(
    pages: readonly RenderPage[],
    frames: readonly Frame[],
    target: CaptureTarget,
    moving: Set<Frame>,
    layer: LayerId,
    format: FormatSpec,
    onFrame: () => void,
  ): Promise<CaptureStats> {
    const { ctx } = this;
    const { blends } = ctx;
    const stats: CaptureStats = { blurred: [], subframeCaptures: 0, maxSamples: 0 };
    const file = (dir: string, frame: Frame, ext: 'png' | 'jpg') => path.join(dir, frameFileName(target.name, frame, ext));
    let sizeChecked = false;
    const checkSize = (buf: Buffer) => {
      if (sizeChecked) return;
      sameFrameSize(buf, format);
      sizeChecked = true;
    };
    if (blends && moving.size && !target.overlay) await fs.mkdir(target.blurDir, { recursive: true });

    await forEachFrameOnPages(
      pages,
      frames,
      async (p, frame) => {
        if (blends && moving.has(frame)) {
          const mb = ctx.spec.motionBlur;
          const bounds = shutterBounds(ctx.timeline, frame, layer);
          const count = samplesForFrame(ctx.project, ctx.timeline, frame, layer, format, mb, bounds);
          const samples = shutterSamples(frame, { samples: count, shutterAngle: mb.shutterAngle }, bounds);
          const pngs: Buffer[] = [];
          await withPageRetry(p, ctx.signal, async () => {
            pngs.length = 0;
            for (const sample of samples) {
              await p.setFrame(sample.time);
              const png = await p.capture('png');
              checkSize(png);
              pngs.push(png);
            }
          });
          stats.subframeCaptures += samples.length;
          stats.maxSamples = Math.max(stats.maxSamples, count);
          stats.blurred.push(frame);
          await blends.submit({ pngs, weights: samples.map((s) => s.weight), opaque: !target.overlay }, async (png) => {
            if (target.overlay) await fs.writeFile(file(target.sequenceDir!, frame, 'png'), png);
            else {
              if (target.sequenceDir) await fs.writeFile(file(target.blurDir, frame, 'png'), png);
              if (target.stills.has(frame)) await fs.writeFile(file(target.stillsDir, frame, 'png'), png);
            }
            onFrame();
          });
          return;
        }
        await withPageRetry(p, ctx.signal, async () => {
          await p.setFrame(frame);
          if (target.overlay) {
            const png = await p.capture('png');
            checkSize(png);
            await fs.writeFile(file(target.sequenceDir!, frame, 'png'), png);
            return;
          }
          if (target.sequenceDir) {
            const jpeg = await p.capture('jpeg', JPEG_QUALITY);
            checkSize(jpeg);
            await fs.writeFile(file(target.sequenceDir, frame, 'jpg'), jpeg);
          }
          if (target.stills.has(frame)) await fs.writeFile(file(target.stillsDir, frame, 'png'), await p.capture('png'));
        });
        onFrame();
      },
      ctx.signal,
    );
    await blends?.drain();
    if (!target.overlay && target.sequenceDir && stats.blurred.length) {
      await pngFramesToJpeg(target.blurDir, target.sequenceDir, target.name, stats.blurred, ctx.signal);
    }
    await fs.rm(target.blurDir, { recursive: true, force: true });
    return stats;
  }

  /** Captures the output's frames again with `platform`'s player UI drawn on top, for a review copy. */
  private async captureReview(job: OutputJob, pool: PagePool, platform: PlatformId, stillsDir: string): Promise<ReviewCapture> {
    const { ctx } = this;
    const { layer, format, locale, name, plan } = job;
    const reviewName = reviewOutputName(name, platform);
    const tempDir = path.join(ctx.jobDir, reviewName);
    if (plan.sequence) await fs.mkdir(tempDir, { recursive: true });
    const total = plan.capture.length;
    const tag = { format: format.id, layer, locale, review: platform };
    ctx.emit({
      phase: 'capturing',
      ...tag,
      frame: 0,
      totalFrames: total,
      message: `REVIEW ONLY copy with ${PLATFORM_LABELS[platform]} UI burned in: ${total} frames to capture`,
    });

    const url = renderPageUrl(ctx.baseUrl, {
      project: ctx.projectUrl,
      format: format.id,
      layer,
      locale,
      frameSources: ctx.frameSourcesUrl,
      beats: ctx.spec.beatIds,
      reviewOverlay: platform,
      placeholderLabels: ctx.spec.showPlaceholderLabels,
    });
    const { info, pages } = await pool.load(url, false, Math.ceil(total / 4), ctx.signal);
    if (info.reviewOverlay !== platform) {
      throw new Error(`The render page ignored reviewOverlay=${platform} (it reported ${String(info.reviewOverlay)}). Is the render server serving an old build?`);
    }

    let done = 0;
    let lastEmit = 0;
    const target: CaptureTarget = {
      name: reviewName,
      overlay: false,
      sequenceDir: plan.sequence ? tempDir : undefined,
      stills: new Set(plan.stills),
      stillsDir,
      blurDir: `${tempDir}-blur`,
    };
    await this.captureFrames(pages, plan.capture, target, this.motionFor(layer, locale, plan.capture).moving, layer, format, () => {
      done++;
      const now = Date.now();
      if (done === total || now - lastEmit >= PROGRESS_INTERVAL_MS) {
        lastEmit = now;
        ctx.emit({ phase: 'capturing', ...tag, frame: done, totalFrames: total });
      }
    });
    return { platform, name: reviewName, tempDir, stills: plan.stills.map((frame) => path.join(stillsDir, frameFileName(reviewName, frame, 'png'))) };
  }

  async render(job: OutputJob, pool: PagePool): Promise<void> {
    const { ctx } = this;
    const { layer, format, locale, name, dir, plan } = job;
    const overlay = isOverlayLayer(layer);
    const startedAt = new Date();
    const fps = ctx.project.fps;
    const frameCount = ctx.range[1] - ctx.range[0];

    this.incomplete.add(dir);
    await fs.rm(dir, { recursive: true, force: true });
    await fs.mkdir(dir, { recursive: true });
    const framesDir = path.join(dir, 'frames');
    const tempDir = path.join(ctx.jobDir, name);
    const stillsDir = path.join(dir, 'stills');
    const sequenceDir = overlay ? framesDir : tempDir;
    await fs.mkdir(sequenceDir, { recursive: true });
    if (plan.stills.length) await fs.mkdir(stillsDir, { recursive: true });

    if (plan.empty.length) {
      const blank = await this.blankPng(format);
      for (const frame of plan.empty) await linkOrCopy(blank, path.join(sequenceDir, frameFileName(name, frame, 'png')));
    }
    const total = plan.capture.length + plan.empty.length;
    let done = plan.empty.length;
    let lastEmit = 0;
    let lastEmitted = done;
    const progress = (force = false) => {
      const now = Date.now();
      if (done === lastEmitted || (!force && done < total && now - lastEmit < PROGRESS_INTERVAL_MS)) return;
      lastEmit = now;
      lastEmitted = done;
      ctx.emit({ phase: 'capturing', format: format.id, layer, locale, frame: done, totalFrames: total });
    };
    const motion = this.motionFor(layer, locale, plan.capture);
    const blur = motion.moving.size ? `, ${motion.moving.size} motion-blurred (${ctx.spec.motionBlur.samples}+ sub-frames each)` : '';
    // The first event carries the reused-frame count, so frame rates computed from it cover captures only.
    ctx.emit({
      phase: 'capturing',
      format: format.id,
      layer,
      locale,
      frame: done,
      totalFrames: total,
      message: overlay
        ? `${plan.capture.length} frames to capture${blur}, ${plan.empty.length} empty (shared transparent PNG)`
        : `${plan.capture.length} frames to capture${blur}`,
    });

    let captureStarted = Date.now();
    let page: RenderPage | undefined;
    let fonts: FontStatus[] | null = null;
    let stats: CaptureStats = { blurred: [], subframeCaptures: 0, maxSamples: 0 };
    if (plan.capture.length) {
      const url = renderPageUrl(ctx.baseUrl, {
        project: ctx.projectUrl,
        format: format.id,
        layer,
        locale,
        frameSources: ctx.frameSourcesUrl,
        beats: ctx.spec.beatIds,
        placeholderLabels: ctx.spec.showPlaceholderLabels,
      });
      const { info, pages } = await pool.load(url, overlay, Math.ceil(plan.capture.length / 4), ctx.signal);
      if (info.durationFrames !== ctx.timeline.durationFrames || info.fps !== fps) {
        throw new Error(
          `The render page sees ${info.durationFrames} frames at ${info.fps} fps but the job expects ${ctx.timeline.durationFrames} at ${fps}; the project or schema changed mid-render?`,
        );
      }
      page = pages[0];
      fonts = info.fonts ?? null;
      await this.validationFor(format, locale, page);

      // Frame rate covers the capture loop only, not page loads or validation.
      captureStarted = Date.now();
      const target: CaptureTarget = {
        name,
        overlay,
        sequenceDir: overlay ? framesDir : plan.sequence ? tempDir : undefined,
        stills: new Set(plan.stills),
        stillsDir,
        blurDir: `${tempDir}-blur`,
      };
      stats = await this.captureFrames(pages, plan.capture, target, motion.moving, layer, format, () => {
        done++;
        progress();
      });
    }
    const captureSeconds = (Date.now() - captureStarted) / 1000;
    progress(true);
    throwIfAborted(ctx.signal);

    const reviews: ReviewCapture[] = [];
    if (plan.capture.length && reviewAppliesTo(layer, format.id)) {
      for (const platform of ctx.spec.reviewOverlays) reviews.push(await this.captureReview(job, pool, platform, stillsDir));
      throwIfAborted(ctx.signal);
    }
    // Overlays only report warnings about beats they draw (plus project-wide ones like font fallback).
    const shown = new Set(ctx.timeline.beats.filter((rb) => layerCanShow(layer, rb.beat)).map((rb) => rb.beat.id));
    if (layer === 'phone' || layer === 'combined') {
      for (const ro of ctx.timeline.deviceOverlays ?? []) shown.add(ro.overlay.id);
    }
    const validation = await this.validationFor(format, locale, page);
    const warnings = validation.warnings.filter((w) => !w.beatId || shown.has(w.beatId));

    if (overlay) {
      for (const frame of plan.stills) {
        await fs.copyFile(path.join(framesDir, frameFileName(name, frame, 'png')), path.join(stillsDir, frameFileName(name, frame, 'png')));
      }
    }
    const motionBlur: ManifestMotionBlur = {
      ...ctx.spec.motionBlur,
      shutter: 'centered on each frame',
      blend: 'linear light, premultiplied alpha',
      adaptive: { maxStepPx: MAX_SUBFRAME_STEP_PX, maxSamples: MAX_ADAPTIVE_SAMPLES },
      blurredFrames: stats.blurred.length,
      singleFrames: plan.capture.length - stats.blurred.length,
      subframeCaptures: stats.subframeCaptures,
      mostSamplesPerFrame: stats.maxSamples,
      spans: motion.spans.map(({ beatId, reason, from, to }) => ({ beatId, reason, from, to })),
    };

    this.encodes.push(async (signal) => {
      const encodeStarted = Date.now();
      const outputs: string[] = [];
      const manifestOutputs: ManifestOutputs = {};
      const sequence = { startNumber: ctx.range[0], frameCount, fps };
      const score = !overlay && plan.sequence ? ctx.scores.get(locale) : undefined;
      let audio = ctx.audio;
      if (score) {
        const wav = path.join(dir, `${name}.wav`);
        await fs.copyFile(score.file, wav);
        manifestOutputs.wav = path.basename(wav);
        outputs.push(wav);
        audio = [{ path: wav, sourceStartSec: 0, durationSec: frameCount / fps, offsetSec: 0 }];
      }
      let withAudio = false;

      if (overlay && ctx.spec.outputs.prores && plan.sequence) {
        const mov = path.join(dir, `${name}.mov`);
        ctx.emit({ phase: 'encoding', format: format.id, layer, locale, message: `${name}.mov (ProRes 4444 with alpha)` });
        await encodeProres({ ...sequence, pattern: path.join(framesDir, framePattern(name, 'png')) }, mov, {
          timecode: smpteTimecode(ctx.range[0], fps),
          title: name,
          signal,
        });
        outputs.push(mov);
        manifestOutputs.prores = path.basename(mov);
      }
      if (!overlay && plan.sequence) {
        const mp4 = path.join(dir, `${name}.mp4`);
        withAudio = audio.length > 0;
        const soundtrack = score ? ', procedural score' : withAudio ? ', plate audio' : '';
        ctx.emit({ phase: 'encoding', format: format.id, layer, locale, message: `${name}.mp4 (H.264${soundtrack})` });
        await encodeMp4({ ...sequence, pattern: path.join(tempDir, framePattern(name, 'jpg')) }, mp4, { audio, title: name, signal });
        outputs.push(mp4);
        manifestOutputs.mp4 = path.basename(mp4);
      }
      const encodeSeconds = (Date.now() - encodeStarted) / 1000;

      if (overlay && ctx.spec.outputs.pngSequence && plan.sequence) {
        outputs.unshift(framesDir);
        manifestOutputs.frames = {
          dir: 'frames',
          pattern: `frames/${framePattern(name, 'png')}`,
          count: frameCount,
          firstFrame: ctx.range[0],
          reusedTransparent: plan.empty.length,
        };
      } else if (overlay) {
        await fs.rm(framesDir, { recursive: true, force: true });
      }
      await fs.rm(tempDir, { recursive: true, force: true });
      if (plan.stills.length) {
        const stillFiles = plan.stills.map((frame) => path.join(stillsDir, frameFileName(name, frame, 'png')));
        outputs.push(...stillFiles);
        manifestOutputs.stills = stillFiles.map((file) => path.relative(dir, file).split(path.sep).join('/'));
      }

      const reviewCopies: ManifestReviewCopy[] = [];
      for (const review of reviews) {
        const label = PLATFORM_LABELS[review.platform];
        const copy: ManifestReviewCopy = { platform: review.platform, label, safeZone: { ...PLATFORM_SAFE_ZONES[review.platform] } };
        if (plan.sequence) {
          const mp4 = path.join(dir, `${review.name}.mp4`);
          ctx.emit({ phase: 'encoding', format: format.id, layer, locale, review: review.platform, message: `${review.name}.mp4 (H.264, REVIEW ONLY: ${label} UI burned in)` });
          await encodeMp4({ ...sequence, pattern: path.join(review.tempDir, framePattern(review.name, 'jpg')) }, mp4, {
            audio,
            title: `${review.name} (review only, not a deliverable)`,
            signal,
          });
          outputs.push(mp4);
          copy.mp4 = path.basename(mp4);
        }
        await fs.rm(review.tempDir, { recursive: true, force: true });
        if (review.stills.length) {
          outputs.push(...review.stills);
          copy.stills = review.stills.map((file) => path.relative(dir, file).split(path.sep).join('/'));
        }
        reviewCopies.push(copy);
      }

      const manifest: RenderManifest = {
        manifestVersion: MANIFEST_VERSION,
        tool: 'muse-chat-tool',
        createdAt: new Date().toISOString(),
        jobId: ctx.jobId,
        name,
        project: {
          id: ctx.project.id,
          name: ctx.project.name,
          revision: ctx.project.revision,
          schemaVersion: ctx.project.schemaVersion,
          path: repoRelative(ctx.projectAbs),
          sha256: ctx.projectSha256,
          updatedAt: ctx.project.updatedAt,
        },
        layer,
        alpha: overlay,
        format: { id: format.id, label: format.label, width: format.width, height: format.height, safe: format.safe },
        fps,
        locale,
        frameCount,
        durationSeconds: frameCount / fps,
        startFrame: ctx.range[0],
        startTimecode: smpteTimecode(ctx.range[0], fps),
        timelineDurationFrames: ctx.timeline.durationFrames,
        beatSelection: ctx.spec.beatIds ?? null,
        beats: manifestBeats(ctx.project, ctx.timeline, layer, locale, ctx.range),
        assets: manifestAssets(ctx.project, ctx.assetUses, ctx.assetFiles, layer, locale),
        placeholders: placeholderReport(ctx.project, ctx.timeline, ctx.assetUses, ctx.assetFiles, layer, locale),
        placeholderLabelsShown: ctx.spec.showPlaceholderLabels,
        motionBlur,
        warnings,
        validation: { bubbleBoxes: validation.bubbleBoxes },
        fonts,
        outputs: manifestOutputs,
        score: score?.metadata,
        review: reviewCopies.length ? { reviewOnly: true, deliverable: false, note: REVIEW_NOTE, copies: reviewCopies } : undefined,
        encoding: {
          ...(manifestOutputs.prores ? { prores: PRORES_SETTINGS } : {}),
          ...(manifestOutputs.mp4 ? { mp4: { ...MP4_SETTINGS, withAudio } } : {}),
        },
        timing: {
          startedAt: startedAt.toISOString(),
          finishedAt: new Date().toISOString(),
          captureSeconds: Math.round(captureSeconds * 100) / 100,
          encodeSeconds: Math.round(encodeSeconds * 100) / 100,
          capturedFrames: plan.capture.length,
          reusedTransparentFrames: plan.empty.length,
          captureFps: captureSeconds > 0 ? Math.round((plan.capture.length / captureSeconds) * 10) / 10 : 0,
        },
      };
      const manifestPath = path.join(dir, 'manifest.json');
      await writeManifest(manifestPath, manifest);
      this.incomplete.delete(dir);
      this.onResult({ outputs, manifest: manifestPath });
    });
  }
}

/** Orders a (format, locale) group so outputs that capture come first; their page measures diagnostics for the rest. */
function orderOutputs(jobs: OutputJob[]): OutputJob[] {
  return [...jobs].sort((a, b) => Number(b.plan.capture.length > 0) - Number(a.plan.capture.length > 0));
}

export async function runRenderJob(
  spec: RenderJobRequest,
  onProgress: (p: RenderJobProgress) => void,
  opts: RenderJobOptions = {},
): Promise<RenderResult> {
  const jobId = opts.jobId ?? `job-${nanoid(8)}`;
  const signal = opts.signal;
  const jobStarted = Date.now();
  const emit = (p: Omit<RenderJobProgress, 'jobId'>) => {
    try {
      onProgress({ jobId, ...p });
    } catch {
      // A failing listener must not fail the render.
    }
  };

  let server: RenderServer | undefined;
  let browser: Browser | undefined;
  let pool: PagePool | undefined;
  let outputDir: string | undefined;
  let createdOutputDir = false;
  const jobDir = path.join(REPO_ROOT, 'cache', 'jobs', safeNamePart(jobId));
  const encodes = new EncodeQueue(signal);
  let renderer: OutputRenderer | undefined;
  let blender: Blender | undefined;

  try {
    emit({ phase: 'preparing', message: 'Loading the project' });
    const { project, abs: projectAbs, bytes } = await loadProject(spec.projectPath);
    const resolved = resolveJobSpec(spec, project);
    const timeline = buildTimeline(project, resolved.beatIds ? { beatIds: resolved.beatIds } : undefined);
    const range = resolveFrameRange(timeline, resolved.frameRange);
    const formats = resolved.formats.map(getFormat);
    const fps = project.fps;

    // One plan per (format, layer); plans don't depend on the format or locale but stay indexed for clarity.
    const plans = formats.map(() => resolved.layers.map((layer) => planLayerFrames(timeline, layer, range, resolved.outputs)));
    const work = resolved.layers.some((_, i) => plans[0]![i]!.capture.length + plans[0]![i]!.empty.length > 0);
    if (!work) throw new Error('Nothing to render: the requested outputs are all switched off (check --no-png/--no-prores/--no-mp4 and --still).');

    const outDir = spec.outDir
      ? resolveRepoPath(spec.outDir)
      : await uniqueDir(path.join(REPO_ROOT, 'exports', safeNamePart(project.id), timestampDirName()));
    outputDir = outDir;
    createdOutputDir = !spec.outDir;
    await fs.mkdir(outDir, { recursive: true });
    await fs.mkdir(jobDir, { recursive: true });
    const projectSnapshot = path.join(jobDir, 'project.muse.json');
    await fs.writeFile(projectSnapshot, bytes);

    throwIfAborted(signal);
    emit({ phase: 'extracting', message: 'Checking video frames' });
    let lastExtractEmit = 0;
    const frameSources: FrameSourceMap = await ensureFrameSources(project, {
      repoRoot: REPO_ROOT,
      formats,
      beatIds: resolved.beatIds,
      frameRange: range,
      frames: videoFrames(plans, resolved.layers),
      layers: resolved.layers,
      locales: resolved.locales,
      signal,
      onProgress: (p) => {
        const now = Date.now();
        if (p.done !== 0 && p.done !== p.total && now - lastExtractEmit < PROGRESS_INTERVAL_MS) return;
        lastExtractEmit = now;
        emit({ phase: 'extracting', message: p.message, frame: p.done, totalFrames: p.total });
      },
    });
    const frameSourcesFile = path.join(jobDir, 'frameSources.json');
    await fs.writeFile(frameSourcesFile, JSON.stringify(frameSources, null, 2));

    const assetUses = collectAssetUses(project, timeline);
    const ctx: JobContext = {
      jobId,
      project,
      projectAbs,
      projectSha256: createHash('sha256').update(bytes).digest('hex'),
      timeline,
      range,
      spec: resolved,
      outputDir: outDir,
      jobDir,
      baseUrl: '',
      projectUrl: repoUrlPath(projectSnapshot),
      frameSourcesUrl: repoUrlPath(frameSourcesFile),
      assetUses,
      assetFiles: await statAssetFiles(project, assetUses, REPO_ROOT),
      audio: resolved.includePlateAudio && !resolved.score && resolved.layers.includes('combined')
        ? await plateAudioClips(project, timeline, range)
        : [],
      scores: new Map(),
      blends: undefined,
      signal,
      emit,
    };
    const mb = resolved.motionBlur;
    const anyMotion =
      mb.enabled &&
      resolved.layers.some((layer, li) =>
        resolved.locales.some((locale) => movingFrames(timeline, motionSpans(project, timeline, layer, locale), plans[0]![li]!.capture, mb).size > 0),
      );
    if (anyMotion) {
      const created = await createBlender();
      blender = created.blender;
      ctx.blends = new BlendQueue(blender);
      emit({
        phase: 'preparing',
        message: created.note ?? `Motion blur: ${mb.shutterAngle}° shutter, ${mb.samples} sub-frames per moving frame, blended on ${blender.threads} worker threads`,
      });
    }
    if (resolved.score) {
      for (const [index, locale] of resolved.locales.entries()) {
        throwIfAborted(signal);
        emit({ phase: 'preparing', locale, message: `Composing and mixing the ${locale} score` });
        const plates = resolved.includePlateAudio ? await plateAudioClips(project, timeline, [0, timeline.durationFrames], locale) : [];
        const score = await renderScore(project, timeline, locale, range, path.join(jobDir, 'audio-' + index), plates, signal);
        ctx.scores.set(locale, score);
      }
    } else if (resolved.includePlateAudio && resolved.layers.includes('combined') && !ctx.audio.length) {
      emit({ phase: 'preparing', message: 'No plate audio in the rendered scene beats; the MP4 will be silent' });
    }

    const baseUrl = opts.baseUrl ?? process.env.MUSE_RENDER_URL;
    if (baseUrl) {
      ctx.baseUrl = baseUrl;
    } else if (process.env.MUSE_RENDER_STATIC === '1') {
      emit({ phase: 'preparing', message: 'Starting the static render server' });
      server = await startStaticRenderServer({ repoRoot: REPO_ROOT });
      ctx.baseUrl = server.url;
    } else {
      emit({ phase: 'preparing', message: 'Starting the render server' });
      server = await startRenderServer({ repoRoot: REPO_ROOT });
      ctx.baseUrl = server.url;
    }
    throwIfAborted(signal);
    emit({ phase: 'preparing', message: 'Launching Chromium' });
    browser = await launchBrowser();

    const outputs: string[] = [];
    const manifests: string[] = [];
    renderer = new OutputRenderer(ctx, encodes, (result) => {
      outputs.push(...result.outputs);
      manifests.push(result.manifest);
    });

    for (const [fi, format] of formats.entries()) {
      pool = await PagePool.create(browser, format, resolved.concurrency);
      for (const locale of resolved.locales) {
        const group = resolved.layers.map((layer, li): OutputJob => {
          const name = outputName(project.id, layer, format.id, fps, locale);
          return { layer, format, locale, name, dir: path.join(outDir, name), plan: plans[fi]![li]! };
        });
        for (const job of orderOutputs(group)) {
          if (!job.plan.capture.length && !job.plan.empty.length) continue;
          encodes.throwIfFailed();
          await renderer.render(job, pool);
        }
      }
      await pool.close();
      pool = undefined;
    }

    await encodes.drain();
    const seconds = (Date.now() - jobStarted) / 1000;
    const order = (file: string) => manifests.findIndex((m) => file.startsWith(path.dirname(m) + path.sep));
    outputs.sort((a, b) => order(a) - order(b));
    emit({ phase: 'done', message: `${manifests.length} output${manifests.length === 1 ? '' : 's'} in ${seconds.toFixed(1)}s`, outputs });
    return { jobId, outputDir: outDir, outputs, manifests: [...manifests].sort((a, b) => a.localeCompare(b)) };
  } catch (err) {
    const cancelled = Boolean(signal?.aborted) || isAbortError(err);
    await encodes.abort();
    emit({ phase: 'error', message: cancelled ? 'Cancelled' : errorMessage(err) });
    if (cancelled && createdOutputDir && outputDir) await fs.rm(outputDir, { recursive: true, force: true });
    else if (renderer) for (const dir of renderer.incomplete) await fs.rm(dir, { recursive: true, force: true });
    throw cancelled ? new RenderCancelledError() : err;
  } finally {
    await pool?.close();
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
    await blender?.close();
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
