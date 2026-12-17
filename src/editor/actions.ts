import { useMemo } from 'react';
import type { FormatId, Locale, Project, SceneBeat } from '../engine/schema';
import { beatAt, buildTimeline, type ResolvedBeat, type ResolvedDeviceOverlay, type Timeline } from '../engine/timeline';
import { record, redo as redoStep, undo as undoStep, type EditContext, type History, type Restore } from './history';
import { beatConversationId } from './model/beats';
import { moveLines } from './model/edit';
import { computeGroupMoveUpdates, resolveSelectedBubbleStarts, toggleIdInSelection } from './stage/multiSelect';
import { getState, setState, useEditor, type EditorState, type Selection } from './store';

/** Token of the history step that can still absorb edits (see history.record). */
let openToken: string | undefined;
/** Id of the pointer gesture in progress, 0 when none. */
let pointerGesture = 0;
let gestureSeq = 0;

// ---------- timeline ----------

const timelineCache = new WeakMap<Project, Timeline>();

export function getTimeline(project: Project): Timeline {
  let tl = timelineCache.get(project);
  if (!tl) {
    tl = buildTimeline(project);
    timelineCache.set(project, tl);
  }
  return tl;
}

export function useTimeline(): Timeline {
  const project = useEditor((s) => s.project);
  return useMemo(() => (project ? getTimeline(project) : { fps: 24, durationFrames: 0, beats: [], deviceOverlays: [] }), [project]);
}

export function lastFrame(project: Project): number {
  return Math.max(0, getTimeline(project).durationFrames - 1);
}

export function resolvedBeat(project: Project, beatId: string | undefined): ResolvedBeat | undefined {
  if (!beatId) return undefined;
  return getTimeline(project).beats.find((rb) => rb.beat.id === beatId);
}

export function resolvedDeviceOverlay(project: Project, overlayId: string | undefined): ResolvedDeviceOverlay | undefined {
  if (!overlayId) return undefined;
  return getTimeline(project).deviceOverlays.find((ro) => ro.overlay.id === overlayId);
}

/** The enabled beat under the playhead (or the last one when past the end). */
export function currentResolvedBeat(project: Project, frame: number): ResolvedBeat | undefined {
  const tl = getTimeline(project);
  return beatAt(tl, frame) ?? tl.beats[tl.beats.length - 1];
}

// ---------- edits + history ----------

export interface UpdateOptions {
  /**
   * Edits with the same key merge into one undo step until focus moves or another step starts
   * (typing in one field, nudging one number). Edits made during one pointer drag always merge.
   */
  key?: string;
  select?: Partial<Selection>;
}

function editContext(s: EditorState, selection: Selection = s.selection): EditContext {
  return { selection, locale: s.locale, format: s.format };
}

/** Apply an edit to a copy of the project. Returns false when nothing changed. */
export function update(recipe: (draft: Project) => void, opts: UpdateOptions = {}): boolean {
  const s = getState();
  const prev = s.project;
  if (!prev) return false;
  const draft = structuredClone(prev);
  recipe(draft);
  if (JSON.stringify(draft) === JSON.stringify(prev)) {
    if (opts.select) {
      const nextSel = sanitizeSelection(mergeSelection(s.selection, opts.select), prev);
      setState({ selection: nextSel, selectedLineIds: nextSel.selectedLineIds ?? [] });
    }
    return false;
  }
  const selection = opts.select
    ? sanitizeSelection(mergeSelection(s.selection, opts.select), draft)
    : sanitizeSelection(s.selection, draft);
  const token = pointerGesture ? `pointer:${pointerGesture}` : opts.key !== undefined ? `key:${opts.key}` : undefined;
  const history = record(
    { past: s.past, future: s.future, open: openToken },
    { before: prev, after: draft, contextBefore: editContext(s), contextAfter: editContext(s, selection) },
    token,
  );
  openToken = history.open;
  setState({
    project: draft,
    past: history.past,
    future: history.future,
    editVersion: s.editVersion + 1,
    saveStatus: 'dirty',
    selection,
    selectedLineIds: selection.selectedLineIds ?? [],
    frame: Math.min(s.frame, lastFrame(draft)),
  });
  return true;
}

/** Ends coalescing so the next edit starts a fresh undo step (focus changes, project switches). */
export function commitBoundary(): void {
  openToken = undefined;
}

/** A primary pointer went down: edits until it's released form one undo step. */
export function beginPointerGesture(): void {
  pointerGesture = ++gestureSeq;
}

/** The pointer was released, or keyboard/form input interrupted the gesture. */
export function endPointerGesture(): void {
  if (!pointerGesture) return;
  if (openToken === `pointer:${pointerGesture}`) openToken = undefined;
  pointerGesture = 0;
}

function restore(r: Restore | null): void {
  const s = getState();
  if (!s.project || !r) return;
  // revision/updatedAt belong to the file on disk, not to the edit history
  const project = { ...r.project, revision: s.project.revision, updatedAt: s.project.updatedAt };
  const { locale, format, selection } = r.context;
  const known = (l: Locale) => l === project.defaultLocale || !!project.locales[l];
  const nextSel = sanitizeSelection(selection, project);
  openToken = undefined;
  setState({
    project,
    past: r.history.past,
    future: r.history.future,
    editVersion: s.editVersion + 1,
    saveStatus: 'dirty',
    // back to where the change was made, so undoing a ja-JP override or a 16:9 pin is visible
    selection: nextSel,
    selectedLineIds: nextSel.selectedLineIds ?? [],
    locale: known(locale) ? locale : known(s.locale) ? s.locale : project.defaultLocale,
    format,
    frame: Math.min(s.frame, lastFrame(project)),
  });
}

function currentHistory(): History {
  const s = getState();
  return { past: s.past, future: s.future, open: openToken };
}

export function undo(): void {
  restore(undoStep(currentHistory()));
}

export function redo(): void {
  restore(redoStep(currentHistory()));
}

// ---------- selection ----------

function mergeSelection(prev: Selection, patch: Partial<Selection>, replace = false): Selection {
  if (replace) {
    const next: Selection = { ...patch };
    if ('lineId' in patch && !('selectedLineIds' in patch)) {
      next.selectedLineIds = patch.lineId ? [patch.lineId] : undefined;
    }
    return next;
  }

  const next: Selection = { ...prev, ...patch };
  // a phone multi-selection survives only edits that pass it along; any other selection drops it
  if (!('deviceOverlayIds' in patch)) next.deviceOverlayIds = undefined;
  const selectingOverlay = 'deviceOverlayId' in patch && !!patch.deviceOverlayId;
  const selectingBeat = 'beatId' in patch && !!patch.beatId && !selectingOverlay;
  if (selectingOverlay) {
    next.beatId = undefined;
  } else if (selectingBeat) {
    next.deviceOverlayId = undefined;
  }

  const beatChanged = 'beatId' in patch && patch.beatId !== prev.beatId;
  const overlayChanged = 'deviceOverlayId' in patch && patch.deviceOverlayId !== prev.deviceOverlayId;
  const convChanged = 'conversationId' in patch && patch.conversationId !== prev.conversationId;
  const hasLineIdPatch = 'lineId' in patch;
  const hasSelectedIdsPatch = 'selectedLineIds' in patch;

  if ((beatChanged || overlayChanged || convChanged) && !hasLineIdPatch && !hasSelectedIdsPatch) {
    next.lineId = undefined;
    next.selectedLineIds = undefined;
  }
  if (beatChanged || overlayChanged) {
    if (!('punchIn' in patch)) next.punchIn = undefined;
    if (!('entrance' in patch)) next.entrance = undefined;
    if (!('poseId' in patch)) next.poseId = undefined;
  }

  if (hasSelectedIdsPatch) {
    const ids = patch.selectedLineIds ?? [];
    next.selectedLineIds = ids.length > 0 ? [...ids] : undefined;
    if (!hasLineIdPatch) {
      next.lineId = ids.length > 0 ? ids[ids.length - 1] : undefined;
    }
    if (ids.length > 0) {
      if (!('punchIn' in patch)) next.punchIn = undefined;
      if (!('entrance' in patch)) next.entrance = undefined;
      if (!('poseId' in patch)) next.poseId = undefined;
    }
  } else if (hasLineIdPatch) {
    if (patch.lineId) {
      next.selectedLineIds = [patch.lineId];
      if (!('punchIn' in patch)) next.punchIn = undefined;
      if (!('entrance' in patch)) next.entrance = undefined;
      if (!('poseId' in patch)) next.poseId = undefined;
    } else {
      next.selectedLineIds = undefined;
    }
  }

  if (patch.punchIn || patch.entrance || patch.poseId) {
    next.lineId = undefined;
    next.selectedLineIds = undefined;
  }
  if (patch.poseId) {
    if (!('punchIn' in patch)) next.punchIn = undefined;
    if (!('entrance' in patch)) next.entrance = undefined;
  } else if (patch.punchIn || patch.entrance) {
    if (!('poseId' in patch)) next.poseId = undefined;
  }

  return next;
}

/** The selected device overlay group that still exists: deduped, primary included, or empty when under 2 clips. */
function sanitizeOverlayGroup(sel: Selection, project: Project): { primaryId?: string; group: string[] } {
  const existing = new Set((project.deviceOverlays ?? []).map((o) => o.id));
  const group: string[] = [];
  for (const id of sel.deviceOverlayIds ?? []) {
    if (existing.has(id) && !group.includes(id)) group.push(id);
  }
  const primaryId = sel.deviceOverlayId && existing.has(sel.deviceOverlayId) ? sel.deviceOverlayId : group[group.length - 1];
  if (primaryId && group.length > 0 && !group.includes(primaryId)) group.push(primaryId);
  return { primaryId, group: group.length > 1 ? group : [] };
}

export function sanitizeSelection(sel: Selection, project: Project): Selection {
  const out: Selection = {};
  const { primaryId, group } = sanitizeOverlayGroup(sel, project);
  const multiOverlay = group.length > 1;
  const overlay = primaryId ? (project.deviceOverlays ?? []).find((o) => o.id === primaryId) : undefined;
  const beat = !overlay && sel.beatId ? project.beats.find((b) => b.id === sel.beatId) : undefined;
  if (overlay) out.deviceOverlayId = overlay.id;
  else if (beat) out.beatId = beat.id;
  if (multiOverlay) out.deviceOverlayIds = group;

  const conv = project.conversations.find((c) => c.id === sel.conversationId);
  if (conv) {
    out.conversationId = conv.id;
    const validIds = new Set(conv.lines.map((l) => l.id));
    const rawIds = sel.selectedLineIds ?? (sel.lineId ? [sel.lineId] : []);
    const deduped: string[] = [];
    for (const id of rawIds) {
      if (validIds.has(id) && !deduped.includes(id)) deduped.push(id);
    }
    if (sel.lineId && validIds.has(sel.lineId) && !deduped.includes(sel.lineId)) {
      deduped.push(sel.lineId);
    }
    if (deduped.length > 0 && !multiOverlay) {
      out.selectedLineIds = deduped;
      out.lineId = sel.lineId && deduped.includes(sel.lineId) ? sel.lineId : deduped[deduped.length - 1];
    }
  }
  if (sel.participantId && project.participants.some((p) => p.id === sel.participantId)) out.participantId = sel.participantId;
  const phoneLike = multiOverlay ? undefined : (overlay ?? (beat?.type === 'phone' ? beat : undefined));
  const validPose =
    sel.poseId && !out.lineId && phoneLike?.poses?.some((p) => p.id === sel.poseId) ? sel.poseId : undefined;
  if (validPose && !sel.punchIn && !sel.entrance) out.poseId = validPose;
  if (sel.punchIn && !out.lineId && !sel.entrance && !out.poseId && phoneLike?.punchIn) out.punchIn = true;
  if (sel.entrance && !out.lineId && !out.punchIn && !out.poseId && phoneLike) out.entrance = true;
  return out;
}

export function select(sel: Partial<Selection>, replace = false): void {
  const s = getState();
  if (!s.project) return;
  const nextSel = sanitizeSelection(mergeSelection(s.selection, sel, replace), s.project);
  const nextIds = nextSel.selectedLineIds ?? [];
  if (JSON.stringify(nextSel) !== JSON.stringify(s.selection)) commitBoundary();
  setState({ selection: nextSel, selectedLineIds: nextIds });
}

function resolveBeatConversation(project: Project, beatId: string, conversationId?: string): string | undefined {
  if (conversationId) return conversationId;
  const beat = project.beats.find((b) => b.id === beatId);
  return beatConversationId(beat);
}

/**
 * Shift-click multi-selection toggle: adds or removes `lineId` from the active beat's selected lines.
 * Switching to a different beat/conversation starts a fresh selection containing only `lineId`.
 */
export function toggleLineSelection(beatId: string, lineId: string, conversationId?: string): void {
  const s = getState();
  if (!s.project) return;
  const convId = resolveBeatConversation(s.project, beatId, conversationId);
  if (!convId) return;
  const sameScope = s.selection.beatId === beatId && s.selection.conversationId === convId;
  const current = sameScope
    ? (s.selection.selectedLineIds ?? (s.selectedLineIds.length > 0 ? s.selectedLineIds : s.selection.lineId ? [s.selection.lineId] : []))
    : [];
  const nextIds = toggleIdInSelection(current, lineId);
  const nextPrimary =
    nextIds.length === 0
      ? undefined
      : nextIds.includes(lineId)
        ? lineId
        : s.selection.lineId && nextIds.includes(s.selection.lineId)
          ? s.selection.lineId
          : nextIds[nextIds.length - 1];
  select({
    beatId,
    conversationId: convId,
    lineId: nextPrimary,
    selectedLineIds: nextIds,
    punchIn: undefined,
    entrance: undefined,
    poseId: undefined,
  });
}

/** Explicitly sets the selected line ids for a beat (empty clears line selection). */
export function setSelectedLines(beatId: string, lineIds: readonly string[], conversationId?: string): void {
  const s = getState();
  if (!s.project) return;
  const convId = resolveBeatConversation(s.project, beatId, conversationId);
  if (!convId) return;
  const nextIds = [...lineIds];
  select({
    beatId,
    conversationId: convId,
    lineId: nextIds.length > 0 ? nextIds[nextIds.length - 1] : undefined,
    selectedLineIds: nextIds,
    punchIn: undefined,
    entrance: undefined,
    poseId: undefined,
  });
}

/** Device overlay ids in the selection: the multi-selected phones, or the single selected clip. */
export function selectedDeviceOverlayIds(sel: Selection): string[] {
  if (sel.deviceOverlayIds && sel.deviceOverlayIds.length > 0) return sel.deviceOverlayIds;
  return sel.deviceOverlayId ? [sel.deviceOverlayId] : [];
}

/**
 * Shift-click on a phone: adds or removes `overlayId` from the selected device overlays. A selected pose / In /
 * punch-in pill counts as its clip; a selected beat starts a fresh selection containing only `overlayId`.
 */
export function toggleDeviceOverlaySelection(overlayId: string): void {
  const s = getState();
  if (!s.project) return;
  const nextIds = toggleIdInSelection(selectedDeviceOverlayIds(s.selection), overlayId);
  if (nextIds.length === 0) {
    select({}, true);
    return;
  }
  const primary = nextIds.includes(overlayId)
    ? overlayId
    : s.selection.deviceOverlayId && nextIds.includes(s.selection.deviceOverlayId)
      ? s.selection.deviceOverlayId
      : nextIds[nextIds.length - 1];
  select({
    deviceOverlayId: primary,
    deviceOverlayIds: nextIds,
    lineId: undefined,
    punchIn: undefined,
    entrance: undefined,
    poseId: undefined,
  });
}

/** Esc or a click on empty space: a phone multi-selection drops back to its primary clip. False when none was active. */
export function clearDeviceOverlayGroup(): boolean {
  if (!getState().selection.deviceOverlayIds) return false;
  select({ deviceOverlayIds: undefined });
  return true;
}

/** Whether arrow-key nudging currently applies (one or more bubbles selected on a scene beat). */
export function canNudgeSelectedBubbles(s: EditorState = getState()): boolean {
  if (!s.project) return false;
  const beat = s.project.beats.find((b): b is SceneBeat => b.id === s.selection.beatId && b.type === 'scene');
  if (!beat || s.selection.conversationId !== beat.conversation) return false;
  const ids = s.selectedLineIds.length > 0 ? s.selectedLineIds : s.selection.lineId ? [s.selection.lineId] : [];
  return ids.length > 0;
}

/** Nudges all selected bubbles on the active scene beat by `(dx, dy)` frame px in a single undo step. */
export function nudgeSelectedBubbles(dx: number, dy: number): boolean {
  if (dx === 0 && dy === 0) return false;
  const s = getState();
  const project = s.project;
  if (!project) return false;
  const beat = project.beats.find((b): b is SceneBeat => b.id === s.selection.beatId && b.type === 'scene');
  if (!beat || s.selection.conversationId !== beat.conversation) return false;
  const ids = s.selectedLineIds.length > 0 ? s.selectedLineIds : s.selection.lineId ? [s.selection.lineId] : [];
  if (ids.length === 0) return false;
  const starts = resolveSelectedBubbleStarts(project, beat.id, beat.conversation, s.format, ids, s.bubbleBoxes);
  if (starts.length === 0) return false;
  const updates = computeGroupMoveUpdates(starts, dx, dy);
  const key = `nudge:${beat.id}:${s.format}:${[...ids].sort().join(',')}`;
  return update((d) => moveLines(d, beat.conversation, s.format, updates), { key });
}

// ---------- transport ----------

export function seek(frame: number): void {
  const s = getState();
  if (!s.project) return;
  const f = Math.max(0, Math.min(lastFrame(s.project), Math.round(frame)));
  if (f !== s.frame) setState({ frame: f });
}

export function stepFrames(delta: number): void {
  const s = getState();
  setState({ playing: false });
  seek(s.frame + delta);
}

export function setPlaying(playing: boolean): void {
  if (getState().playing !== playing) setState({ playing });
}

export function togglePlay(): void {
  setPlaying(!getState().playing);
}

export function jumpToBeatEdge(edge: 'start' | 'end'): void {
  const s = getState();
  if (!s.project) return;
  const rb = currentResolvedBeat(s.project, s.frame);
  if (!rb) return;
  setState({ playing: false });
  if (edge === 'start') {
    // already at the start → previous beat's start
    if (s.frame === rb.start) {
      const tl = getTimeline(s.project);
      const prev = tl.beats[tl.beats.indexOf(rb) - 1];
      seek(prev ? prev.start : 0);
    } else seek(rb.start);
  } else {
    if (s.frame === rb.end - 1) {
      const tl = getTimeline(s.project);
      const next = tl.beats[tl.beats.indexOf(rb) + 1];
      seek(next ? next.end - 1 : rb.end - 1);
    } else seek(rb.end - 1);
  }
}

export function setFormat(format: FormatId): void {
  setState({ format });
}

export function setLocale(locale: Locale): void {
  setState({ locale });
}
