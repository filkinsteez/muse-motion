import fs from 'node:fs/promises';
import type { Asset, Frame, Locale, PhoneBeat, Project, ScreenState } from '../../src/engine/schema';
import type { FontStatus, LayerId, Warning } from '../../src/engine/contracts';
import type { FormatSpec } from '../../src/engine/formats';
import type { PlatformId, SafeInsets } from '../../src/overlays/platform/platforms';
import { deviceOverlayAsPhoneBeat, getAsset, resolveCardPlate, resolveLines, resolveScenePlate, type ResolvedBeat, type Timeline } from '../../src/engine/timeline';
import { DEFAULT_SPACE, SPACES, spaceStandInReason } from '../../src/compositions/space/spaces';
import type { ScoreMetadata } from '../audio/renderScore';
import { MP4_SETTINGS, PRORES_SETTINGS } from './encode';
import { resolveRepoPath, smpteTimecode } from './paths';
import { layerCanShow } from './plan';

export const MANIFEST_VERSION = 1;

const PHONE_LAYERS: LayerId[] = ['phone', 'combined'];
const BACKGROUND_LAYERS: LayerId[] = ['combined'];

export type AssetRole = 'plate' | 'device' | 'screen' | 'background' | 'avatar';

export interface AssetUse {
  assetId: string;
  beatId: string;
  role: AssetRole;
  /** Layers in which this asset is drawn. */
  layers: LayerId[];
}

function threadAvatarIds(project: Project, conversationId: string): string[] {
  const conversation = project.conversations.find((c) => c.id === conversationId);
  const ids: string[] = [];
  for (const participantId of conversation?.participants ?? []) {
    const avatar = project.participants.find((p) => p.id === participantId)?.avatar;
    if (avatar) ids.push(avatar);
  }
  return ids;
}

function screenAssetUses(project: Project, beat: PhoneBeat, state: ScreenState): AssetUse[] {
  switch (state.kind) {
    case 'image':
    case 'video':
      return [{ assetId: state.asset, beatId: beat.id, role: 'screen', layers: PHONE_LAYERS }];
    case 'thread':
      return threadAvatarIds(project, state.conversation).map((assetId) => ({ assetId, beatId: beat.id, role: 'avatar' as const, layers: PHONE_LAYERS }));
    case 'space':
    case 'placeholder':
      return [];
    default: {
      const unreachable: never = state;
      throw new Error(`Unknown screen state: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Every asset reference made by the timeline's beats, with the layers it shows up in. */
export function collectAssetUses(project: Project, timeline: Timeline): AssetUse[] {
  const uses: AssetUse[] = [];
  for (const { beat } of timeline.beats) {
    switch (beat.type) {
      case 'scene':
        // Every plate the beat names; per-output lists keep only the one their locale shows (visibleUses).
        for (const assetId of new Set([beat.plate, ...Object.values(beat.localePlates ?? {})])) {
          if (assetId) uses.push({ assetId, beatId: beat.id, role: 'plate', layers: BACKGROUND_LAYERS });
        }
        break;
      case 'phone':
        if (beat.device.kind === 'asset') uses.push({ assetId: beat.device.asset, beatId: beat.id, role: 'device', layers: PHONE_LAYERS });
        if ((beat.background.kind === 'image' || beat.background.kind === 'video') && beat.background.asset) {
          uses.push({ assetId: beat.background.asset, beatId: beat.id, role: 'background', layers: BACKGROUND_LAYERS });
        }
        for (const state of beat.screen) uses.push(...screenAssetUses(project, beat, state));
        break;
      case 'card':
        if (!(beat.plateStyle === 'inline' && beat.showInlinePlates === false)) {
          for (const assetId of new Set([beat.plate, beat.secondaryPlate, ...Object.values(beat.localePlates ?? {})])) {
            if (assetId) uses.push({ assetId, beatId: beat.id, role: 'plate', layers: BACKGROUND_LAYERS });
          }
        }
        if (beat.phone) {
          if (beat.phone.device.kind === 'asset') uses.push({ assetId: beat.phone.device.asset, beatId: beat.id, role: 'device', layers: PHONE_LAYERS });
          const asPhone: PhoneBeat = { ...beat, type: 'phone', ...beat.phone, background: { kind: 'transparent' } };
          for (const state of beat.phone.screen) uses.push(...screenAssetUses(project, asPhone, state));
        }
        break;
      default: {
        const unreachable: never = beat;
        throw new Error(`Unknown beat type: ${JSON.stringify(unreachable)}`);
      }
    }
  }
  for (const { overlay } of timeline.deviceOverlays ?? []) {
    const asPhone = deviceOverlayAsPhoneBeat(overlay);
    if (overlay.device.kind === 'asset') uses.push({ assetId: overlay.device.asset, beatId: overlay.id, role: 'device', layers: PHONE_LAYERS });
    for (const state of overlay.screen) uses.push(...screenAssetUses(project, asPhone, state));
  }
  return uses;
}

export interface AssetFileInfo {
  exists: boolean;
  size?: number;
  mtime?: string;
}

export async function statAssetFiles(project: Project, uses: AssetUse[], repoRoot: string): Promise<Map<string, AssetFileInfo>> {
  const infos = new Map<string, AssetFileInfo>();
  for (const assetId of new Set(uses.map((u) => u.assetId))) {
    const asset = getAsset(project, assetId);
    if (!asset) {
      infos.set(assetId, { exists: false });
      continue;
    }
    try {
      const stat = await fs.stat(resolveRepoPath(asset.path, repoRoot));
      infos.set(assetId, { exists: stat.isFile(), size: stat.size, mtime: stat.mtime.toISOString() });
    } catch {
      infos.set(assetId, { exists: false });
    }
  }
  return infos;
}

export interface ManifestAsset {
  id: string;
  kind: Asset['kind'] | 'unknown';
  path?: string;
  label?: string;
  roles: AssetRole[];
  beatIds: string[];
  placeholder: boolean;
  exists: boolean;
  size?: number;
  mtime?: string;
  sha256?: string;
  figma?: { fileKey: string; nodeId: string; nodeName?: string; version?: string; url: string };
}

export interface PlaceholderReport {
  /** True when anything in this output is a placeholder or missing; not product verification. */
  any: boolean;
  devices: { beatId: string; detail: string }[];
  screens: { beatId: string; screenIndex: number; title: string; body?: string }[];
  agentUserThreads: { beatId: string; screenIndex: number; conversation: string; detail: string }[];
  assets: { assetId: string; path?: string; label?: string; beatIds: string[] }[];
  missingAssets: { assetId: string; path?: string; beatIds: string[]; reason: string }[];
  scenesWithoutPlate: { beatId: string }[];
}

/** Uses drawn in `layer`; with a locale, scene and card plates other than the one that locale shows are dropped. */
function visibleUses(project: Project, uses: AssetUse[], layer: LayerId, locale: Locale | undefined): AssetUse[] {
  return uses.filter((u) => {
    if (!u.layers.includes(layer)) return false;
    if (u.role !== 'plate' || locale === undefined) return true;
    const beat = project.beats.find((b) => b.id === u.beatId);
    if (beat?.type === 'scene') return resolveScenePlate(beat, locale).assetId === u.assetId;
    if (beat?.type === 'card') {
      if (beat.plateStyle === 'inline' && beat.showInlinePlates === false) return false;
      return resolveCardPlate(beat, locale).assetId === u.assetId || beat.secondaryPlate === u.assetId;
    }
    return true;
  });
}

function groupBeatIds(uses: AssetUse[], assetId: string): string[] {
  return [...new Set(uses.filter((u) => u.assetId === assetId).map((u) => u.beatId))];
}

export function manifestAssets(project: Project, uses: AssetUse[], files: Map<string, AssetFileInfo>, layer: LayerId, locale?: Locale): ManifestAsset[] {
  const shown = visibleUses(project, uses, layer, locale);
  return [...new Set(shown.map((u) => u.assetId))].map((assetId) => {
    const asset = getAsset(project, assetId);
    const file = files.get(assetId) ?? { exists: false };
    const figma = asset?.source.figma;
    return {
      id: assetId,
      kind: asset?.kind ?? 'unknown',
      path: asset?.path,
      label: asset?.label,
      roles: [...new Set(shown.filter((u) => u.assetId === assetId).map((u) => u.role))],
      beatIds: groupBeatIds(shown, assetId),
      placeholder: asset?.placeholder === true,
      exists: file.exists,
      size: file.size,
      mtime: file.mtime,
      sha256: asset?.source.sha256,
      figma: figma ? { fileKey: figma.fileKey, nodeId: figma.nodeId, nodeName: figma.nodeName, version: figma.version, url: figma.url } : undefined,
    };
  });
}

export function placeholderReport(
  project: Project,
  timeline: Timeline,
  uses: AssetUse[],
  files: Map<string, AssetFileInfo>,
  layer: LayerId,
  locale?: Locale,
): PlaceholderReport {
  const report: PlaceholderReport = {
    any: false,
    devices: [],
    screens: [],
    agentUserThreads: [],
    assets: [],
    missingAssets: [],
    scenesWithoutPlate: [],
  };
  const showsPhone = PHONE_LAYERS.includes(layer);
  const showsBackground = BACKGROUND_LAYERS.includes(layer);

  for (const { beat } of timeline.beats) {
    if (beat.type === 'phone' && showsPhone) {
      if (beat.device.kind === 'placeholder') {
        report.devices.push({ beatId: beat.id, detail: 'Placeholder device: no approved photoreal device asset' });
      }
      beat.screen.forEach((state, screenIndex) => {
        if (state.kind === 'placeholder') {
          report.screens.push({ beatId: beat.id, screenIndex, title: state.title, body: state.body });
        } else if (state.kind === 'space') {
          const standIn = spaceStandInReason(state);
          if (standIn) report.screens.push({ beatId: beat.id, screenIndex, title: `PLACEHOLDER — ${standIn}` });
        } else if (state.kind === 'thread') {
          const conversation = project.conversations.find((c) => c.id === state.conversation);
          // museChat is the approved user-chat design; only the history sheet stands in for one.
          if (conversation?.variant === 'agent-user' && state.template === 'conversationHistory') {
            report.agentUserThreads.push({
              beatId: beat.id,
              screenIndex,
              conversation: state.conversation,
              detail: 'In-phone agent-user thread: no approved user-chat design yet, shown under a PLACEHOLDER label',
            });
          }
        }
      });
    }
    if (beat.type === 'scene' && showsBackground && !(locale === undefined ? beat.plate : resolveScenePlate(beat, locale).assetId)) {
      report.scenesWithoutPlate.push({ beatId: beat.id });
    }
  }

  if (showsPhone) {
    for (const { overlay } of timeline.deviceOverlays ?? []) {
      if (overlay.device.kind === 'placeholder') {
        report.devices.push({ beatId: overlay.id, detail: 'Placeholder device: no approved photoreal device asset' });
      }
      overlay.screen.forEach((state, screenIndex) => {
        if (state.kind === 'placeholder') {
          report.screens.push({ beatId: overlay.id, screenIndex, title: state.title, body: state.body });
        } else if (state.kind === 'space') {
          const standIn = spaceStandInReason(state);
          if (standIn) report.screens.push({ beatId: overlay.id, screenIndex, title: `PLACEHOLDER — ${standIn}` });
        } else if (state.kind === 'thread') {
          const conversation = project.conversations.find((c) => c.id === state.conversation);
          if (conversation?.variant === 'agent-user' && state.template === 'conversationHistory') {
            report.agentUserThreads.push({
              beatId: overlay.id,
              screenIndex,
              conversation: state.conversation,
              detail: 'In-phone agent-user thread: no approved user-chat design yet, shown under a PLACEHOLDER label',
            });
          }
        }
      });
    }
  }

  const shown = visibleUses(project, uses, layer, locale);
  for (const assetId of new Set(shown.map((u) => u.assetId))) {
    const asset = getAsset(project, assetId);
    const beatIds = groupBeatIds(shown, assetId);
    if (!asset) {
      report.missingAssets.push({ assetId, beatIds, reason: 'Not in the project asset list' });
      continue;
    }
    if (!files.get(assetId)?.exists) report.missingAssets.push({ assetId, path: asset.path, beatIds, reason: 'File not found' });
    if (asset.placeholder) report.assets.push({ assetId, path: asset.path, label: asset.label, beatIds });
  }

  report.any =
    report.devices.length > 0 ||
    report.screens.length > 0 ||
    report.agentUserThreads.length > 0 ||
    report.assets.length > 0 ||
    report.missingAssets.length > 0 ||
    report.scenesWithoutPlate.length > 0;
  return report;
}

export interface ManifestCue {
  lineId: string;
  speaker: string;
  text: string;
  /** Absolute timeline frames, [in, out). */
  in: Frame;
  out: Frame;
}

export interface ManifestScreen {
  index: number;
  kind: ScreenState['kind'];
  /** Absolute timeline frames while this state is shown, [start, end). */
  start: Frame;
  end: Frame;
  asset?: string;
  conversation?: string;
  title?: string;
  cues?: ManifestCue[];
}

export interface ManifestBeat {
  id: string;
  type: 'phone' | 'scene' | 'card';
  label?: string;
  /** Absolute timeline frames, [start, end). */
  start: Frame;
  end: Frame;
  durationFrames: Frame;
  startTimecode: string;
  /** Whether this layer can draw anything during the beat. */
  visibleInLayer: boolean;
  /** Frames of this beat inside the output, relative to the output's first frame ([start, end)), or null if outside. */
  outputRange: [Frame, Frame] | null;
  /** The plate this output's locale shows, and its trim. */
  plate?: string;
  plateTrimInFrame?: Frame;
  conversation?: string;
  screenStartFrame?: Frame;
  screens?: ManifestScreen[];
  cues?: ManifestCue[];
}

function safeCues(project: Project, conversationId: string, locale: Locale, offset: Frame, duration: Frame, base: Frame, clipEnd: Frame): ManifestCue[] {
  try {
    return resolveLines(project, conversationId, locale, offset, duration).map((line) => ({
      lineId: line.id,
      speaker: line.speaker.id,
      text: line.text,
      in: base + line.inFrame,
      out: Math.min(clipEnd, base + line.outFrame),
    }));
  } catch {
    return [];
  }
}

export function manifestBeats(project: Project, timeline: Timeline, layer: LayerId, locale: Locale, range: [Frame, Frame]): ManifestBeat[] {
  return timeline.beats.map((rb: ResolvedBeat) => {
    const { beat, start, end } = rb;
    const overlapStart = Math.max(start, range[0]);
    const overlapEnd = Math.min(end, range[1]);
    const entry: ManifestBeat = {
      id: beat.id,
      type: beat.type,
      label: beat.label,
      start,
      end,
      durationFrames: end - start,
      startTimecode: smpteTimecode(start, timeline.fps),
      visibleInLayer: layerCanShow(layer, beat),
      outputRange: overlapEnd > overlapStart ? [overlapStart - range[0], overlapEnd - range[0]] : null,
    };
    switch (beat.type) {
      case 'scene': {
        const plate = resolveScenePlate(beat, locale);
        entry.plate = plate.assetId;
        entry.plateTrimInFrame = plate.trimInFrame;
        entry.conversation = beat.conversation;
        entry.cues = safeCues(project, beat.conversation, locale, beat.conversationStart ?? 0, end - start, start, end);
        break;
      }
      case 'phone':
        entry.screenStartFrame = start + beat.screenStartFrame;
        entry.screens = beat.screen.map((state, index) => {
          const next = beat.screen.find((other, j) => j > index && other.atFrame > state.atFrame);
          const screen: ManifestScreen = {
            index,
            kind: state.kind,
            start: start + state.atFrame,
            end: next ? start + next.atFrame : end,
          };
          switch (state.kind) {
            case 'image':
            case 'video':
              screen.asset = state.asset;
              break;
            case 'thread': {
              screen.conversation = state.conversation;
              screen.title = state.title;
              const threadZero = start + beat.screenStartFrame + (state.conversationStart ?? 0);
              screen.cues = safeCues(project, state.conversation, locale, 0, end - threadZero, threadZero, screen.end);
              break;
            }
            case 'space':
              screen.title = `Shared space (${state.placeholderReason ?? SPACES[state.space ?? DEFAULT_SPACE].label})`;
              break;
            case 'placeholder':
              screen.title = state.title;
              break;
            default: {
              const unreachable: never = state;
              throw new Error(`Unknown screen state: ${JSON.stringify(unreachable)}`);
            }
          }
          return screen;
        });
        break;
      case 'card': {
        if (!(beat.plateStyle === 'inline' && beat.showInlinePlates === false)) {
          const plate = resolveCardPlate(beat, locale);
          if (plate.assetId) {
            entry.plate = plate.assetId;
            entry.plateTrimInFrame = plate.trimInFrame;
          }
        }
        break;
      }
      default: {
        const unreachable: never = beat;
        throw new Error(`Unknown beat type: ${JSON.stringify(unreachable)}`);
      }
    }
    return entry;
  });
}

export interface ManifestOutputs {
  wav?: string;
  frames?: { dir: string; pattern: string; count: number; firstFrame: Frame; reusedTransparent: number };
  prores?: string;
  mp4?: string;
  stills?: string[];
}

export interface ManifestTiming {
  startedAt: string;
  finishedAt: string;
  captureSeconds: number;
  encodeSeconds: number;
  capturedFrames: number;
  reusedTransparentFrames: number;
  /** Screenshots per second across all pages for this output. */
  captureFps: number;
}

/** A copy of this output with a platform's player UI mock burned in, for stakeholder review. */
export interface ManifestReviewCopy {
  platform: PlatformId;
  label: string;
  /** File in this folder; absent when only stills were rendered. */
  mp4?: string;
  stills?: string[];
  /** The platform safe zone the overlay was researched with (1080x1920 insets). */
  safeZone: SafeInsets;
}

export interface ManifestReview {
  reviewOnly: true;
  deliverable: false;
  note: string;
  copies: ManifestReviewCopy[];
}

export interface ManifestMotionBlur {
  enabled: boolean;
  samples: number;
  shutterAngle: number;
  /** Sub-frames sit at frame + ((i + 0.5) / samples - 0.5) · shutterAngle / 360, clamped so they never cross a cut. */
  shutter: 'centered on each frame';
  blend: 'linear light, premultiplied alpha';
  /** Fast phone moves get more than `samples` sub-frames so neighbouring samples stay within maxStepPx on screen. */
  adaptive: { maxStepPx: number; maxSamples: number };
  /** Frames inside motion spans, each averaged from its sub-frames; every other frame was captured once. */
  blurredFrames: number;
  singleFrames: number;
  subframeCaptures: number;
  /** Most sub-frames used for one frame. */
  mostSamplesPerFrame: number;
  /** Where this layer moves (absolute timeline frames). */
  spans: { beatId: string; reason: string; from: number; to: number }[];
}

export interface RenderManifest {
  manifestVersion: typeof MANIFEST_VERSION;
  tool: string;
  createdAt: string;
  jobId: string;
  name: string;
  project: { id: string; name: string; revision: number; schemaVersion: number; path: string; sha256: string; updatedAt: string };
  layer: LayerId;
  /** Overlays have straight (unpremultiplied) alpha; combined is opaque. */
  alpha: boolean;
  format: { id: FormatSpec['id']; label: string; width: number; height: number; safe: FormatSpec['safe'] };
  fps: number;
  locale: Locale;
  frameCount: number;
  durationSeconds: number;
  /** Timeline frame of the output's first frame; 0 for full renders. */
  startFrame: Frame;
  startTimecode: string;
  timelineDurationFrames: Frame;
  beatSelection: string[] | null;
  beats: ManifestBeat[];
  assets: ManifestAsset[];
  placeholders: PlaceholderReport;
  /** Whether PLACEHOLDER pills were drawn into the frames; `placeholders` lists them either way. */
  placeholderLabelsShown: boolean;
  motionBlur: ManifestMotionBlur;
  warnings: Warning[];
  /** Scene bubble boxes measured for validate(); null means the bubble overlap/frame/character checks didn't run. */
  validation: { bubbleBoxes: number | null };
  fonts: FontStatus[] | null;
  /** Deliverable files only; review copies are listed under `review`. */
  outputs: ManifestOutputs;
  score?: ScoreMetadata;
  /** Present only when review copies were made (combined 9x16 with --review-overlay). */
  review?: ManifestReview;
  encoding: { prores?: typeof PRORES_SETTINGS; mp4?: typeof MP4_SETTINGS & { withAudio: boolean } };
  timing: ManifestTiming;
}

export async function writeManifest(file: string, manifest: RenderManifest): Promise<void> {
  await fs.writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
}
