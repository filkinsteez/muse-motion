import { newId } from '../../engine/defaults';
import type { DeviceOverlay, Project } from '../../engine/schema';
import { seek, setPlaying, update, type UpdateOptions } from '../actions';
import { copyBeatStrings } from '../model/edit';
import { getState, toast } from '../store';
import { deviceOverlayName } from './deviceOverlayOps';
import { retimeClips, trimClips, writeClipTiming, type ClipEdge, type RetimeAnchor } from './groupTiming';

export interface OverlayStart {
  id: string;
  startFrame: number;
}

/** Overlays whose id is in `ids`, in timeline order (start frame, then track order). */
export function overlaysByIds(project: Project, ids: readonly string[]): DeviceOverlay[] {
  const wanted = new Set(ids);
  return (project.deviceOverlays ?? [])
    .map((overlay, index) => ({ overlay, index }))
    .filter(({ overlay }) => wanted.has(overlay.id))
    .sort((a, b) => a.overlay.startFrame - b.overlay.startFrame || a.index - b.index)
    .map(({ overlay }) => overlay);
}

/** Clamps a shared time shift so the earliest clip never starts before frame 0; the clips keep their offsets. */
export function clampGroupShift(starts: readonly number[], df: number): number {
  if (starts.length === 0) return 0;
  return Math.max(df, -Math.min(...starts));
}

/** Shifts each clip by `df` frames from its `starts` entry (clamped at frame 0). Returns the applied shift. */
export function shiftDeviceOverlays(starts: readonly OverlayStart[], df: number, key?: string): number {
  const shift = clampGroupShift(starts.map((s) => s.startFrame), df);
  update(
    (d) => {
      for (const s of starts) {
        const o = d.deviceOverlays?.find((x) => x.id === s.id);
        if (o) o.startFrame = s.startFrame + shift;
      }
    },
    { key },
  );
  return shift;
}

/** Applies `fn` to every overlay in `ids` as one edit; edits with the same `key` merge into one undo step. */
export function editDeviceOverlays(ids: readonly string[], fn: (overlay: DeviceOverlay) => void, key?: string): void {
  const wanted = new Set(ids);
  update(
    (d) => {
      for (const o of d.deviceOverlays ?? []) {
        if (wanted.has(o.id)) fn(o);
      }
    },
    { key: key ? `device-overlays:${[...ids].sort().join(',')}:${key}` : undefined },
  );
}

function writeTimings(clips: readonly DeviceOverlay[], opts: UpdateOptions): void {
  update((d) => {
    for (const clip of clips) {
      const o = d.deviceOverlays?.find((x) => x.id === clip.id);
      if (o) writeClipTiming(o, clip);
    }
  }, opts);
}

/**
 * Trims every clip in `base` (a snapshot from when the drag began) by `df` frames at `edge`, pills carried along and
 * clamped. Returns the applied (clamped) trim.
 */
export function trimDeviceOverlays(base: readonly DeviceOverlay[], edge: ClipEdge, df: number, opts: UpdateOptions = {}): number {
  const { clips, df: applied } = trimClips(base, edge, df);
  writeTimings(clips, opts);
  return applied;
}

/**
 * Retimes every clip in `base` (a snapshot from when the gesture began) by `factor` around the group's `anchor`:
 * durations, staggered starts, entrances, poses and screen timing all scale together. Returns the applied factor.
 */
export function retimeDeviceOverlays(base: readonly DeviceOverlay[], factor: number, anchor: RetimeAnchor, opts: UpdateOptions = {}): number {
  const { clips, factor: applied } = retimeClips(base, factor, anchor);
  writeTimings(clips, opts);
  return applied;
}

function settleOffset(overlay: DeviceOverlay): number {
  const maxRel = Math.max(0, overlay.durationFrames - 1);
  if (overlay.entrance.direction === 'none') return 0;
  return Math.min(maxRel, overlay.entrance.startFrame + overlay.entrance.durationFrames);
}

/**
 * The frame that shows the phones: the first frame where every enabled one has landed and none has ended, or the
 * primary phone's landing frame when they never share the screen. Returns null while the playhead already shows them.
 */
export function groupPreviewFrame(overlays: readonly DeviceOverlay[], primaryId: string | undefined, frame: number): number | null {
  const shown = overlays.filter((o) => o.enabled !== false);
  if (shown.length === 0) return null;
  const lo = Math.max(...shown.map((o) => o.startFrame + settleOffset(o)));
  const hi = Math.min(...shown.map((o) => o.startFrame + Math.max(1, o.durationFrames) - 1));
  if (lo <= hi) return frame >= lo && frame <= hi ? null : lo;
  const primary = shown.find((o) => o.id === primaryId) ?? shown[0]!;
  const end = primary.startFrame + Math.max(1, primary.durationFrames) - 1;
  if (frame >= primary.startFrame && frame <= end) return null;
  return primary.startFrame + settleOffset(primary);
}

/** Keeps the canvas WYSIWYG while a group edit scrubs: seeks to a frame that shows the phones when needed. */
export function ensureGroupPreviewFrame(ids: readonly string[], primaryId: string | undefined): void {
  const s = getState();
  if (!s.project) return;
  const target = groupPreviewFrame(overlaysByIds(s.project, ids), primaryId, s.frame);
  if (target === null) return;
  setPlaying(false);
  seek(target);
}

/** Seeks into the primary phone's entrance (halfway) unless the playhead is already inside it. */
export function ensureGroupEntrancePreviewFrame(ids: readonly string[], primaryId: string | undefined): void {
  const s = getState();
  if (!s.project) return;
  const overlays = overlaysByIds(s.project, ids);
  const primary = overlays.find((o) => o.id === primaryId) ?? overlays[0];
  if (!primary) return;
  if (primary.entrance.direction === 'none') {
    ensureGroupPreviewFrame(ids, primaryId);
    return;
  }
  const maxRel = Math.max(0, primary.durationFrames - 1);
  const from = primary.startFrame + Math.min(maxRel, primary.entrance.startFrame);
  const to = primary.startFrame + Math.min(maxRel, primary.entrance.startFrame + primary.entrance.durationFrames);
  if (s.frame >= from && s.frame <= to) return;
  setPlaying(false);
  seek(from + Math.round((to - from) / 2));
}

/** Deletes every overlay in `ids` as one undo step, selecting the next clip on the track (or the first beat). */
export function deleteDeviceOverlaysByIds(ids: readonly string[]): void {
  const project = getState().project;
  if (!project) return;
  const list = project.deviceOverlays ?? [];
  const doomed = list.filter((o) => ids.includes(o.id));
  if (doomed.length === 0) return;
  const doomedIds = new Set(doomed.map((o) => o.id));
  const lastIndex = Math.max(...doomed.map((o) => list.indexOf(o)));
  const neighbor =
    list.slice(lastIndex + 1).find((o) => !doomedIds.has(o.id)) ??
    list
      .slice(0, lastIndex)
      .reverse()
      .find((o) => !doomedIds.has(o.id));
  const fallbackBeat = project.beats.find((b) => b.enabled !== false) ?? project.beats[0];
  update(
    (d) => {
      if (!d.deviceOverlays) return;
      d.deviceOverlays = d.deviceOverlays.filter((o) => !doomedIds.has(o.id));
      for (const id of doomedIds) copyBeatStrings(d, id, null);
    },
    {
      select: neighbor
        ? { deviceOverlayId: neighbor.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined }
        : {
            beatId: fallbackBeat?.id,
            deviceOverlayId: undefined,
            lineId: undefined,
            punchIn: undefined,
            entrance: undefined,
            poseId: undefined,
          },
    },
  );
  const label = doomed.length === 1 ? `“${deviceOverlayName(doomed[0]!)}”` : `${doomed.length} phones`;
  toast(`Deleted ${label}. ⌘Z to undo.`, 'info');
}

/**
 * Duplicates every overlay in `ids` as one undo step. The copies keep their relative timing (one shared offset),
 * land right after their originals on the track, re-pair among themselves, and become the new selection.
 */
export function duplicateDeviceOverlaysByIds(ids: readonly string[]): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const originals = (project.deviceOverlays ?? []).filter((o) => ids.includes(o.id));
  if (originals.length === 0) return;
  const offset = Math.min(project.fps, ...originals.map((o) => o.durationFrames));

  const pairCounts = new Map<string, number>();
  for (const o of originals) {
    if (o.pairId) pairCounts.set(o.pairId, (pairCounts.get(o.pairId) ?? 0) + 1);
  }
  const freshPairIds = new Map<string, string>();
  const copies = new Map<string, DeviceOverlay>();
  for (const orig of originals) {
    const copy: DeviceOverlay = structuredClone(orig);
    copy.id = newId('device');
    copy.label = `${deviceOverlayName(orig)} copy`;
    copy.startFrame = orig.startFrame + offset;
    if (orig.pairId && (pairCounts.get(orig.pairId) ?? 0) > 1) {
      let pairId = freshPairIds.get(orig.pairId);
      if (!pairId) {
        pairId = newId('pair');
        freshPairIds.set(orig.pairId, pairId);
      }
      copy.pairId = pairId;
    }
    copies.set(orig.id, copy);
  }

  const primaryOrigId =
    s.selection.deviceOverlayId && copies.has(s.selection.deviceOverlayId)
      ? s.selection.deviceOverlayId
      : originals[originals.length - 1]!.id;
  const primaryCopy = copies.get(primaryOrigId)!;
  update(
    (d) => {
      const next: DeviceOverlay[] = [];
      for (const o of d.deviceOverlays ?? []) {
        next.push(o);
        const copy = copies.get(o.id);
        if (!copy) continue;
        copyBeatStrings(d, o.id, copy.id);
        next.push(copy);
      }
      d.deviceOverlays = next;
    },
    {
      select: {
        deviceOverlayId: primaryCopy.id,
        deviceOverlayIds: originals.map((o) => copies.get(o.id)!.id),
        lineId: undefined,
        punchIn: undefined,
        entrance: undefined,
        poseId: undefined,
      },
    },
  );
  setPlaying(false);
  seek(primaryCopy.startFrame + Math.min(primaryCopy.entrance.durationFrames, Math.max(0, primaryCopy.durationFrames - 1)));
}
