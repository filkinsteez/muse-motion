import { useMemo } from 'react';
import type { FormatId, Locale, Project } from '../engine/schema';
import { beatAt, buildTimeline, type ResolvedBeat, type Timeline } from '../engine/timeline';
import { record, redo as redoStep, undo as undoStep, type EditContext, type History, type Restore } from './history';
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
  return useMemo(() => (project ? getTimeline(project) : { fps: 24, durationFrames: 0, beats: [] }), [project]);
}

export function lastFrame(project: Project): number {
  return Math.max(0, getTimeline(project).durationFrames - 1);
}

export function resolvedBeat(project: Project, beatId: string | undefined): ResolvedBeat | undefined {
  if (!beatId) return undefined;
  return getTimeline(project).beats.find((rb) => rb.beat.id === beatId);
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
    if (opts.select) setState({ selection: sanitizeSelection({ ...s.selection, ...opts.select }, prev) });
    return false;
  }
  const selection = sanitizeSelection({ ...s.selection, ...opts.select }, draft);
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
  openToken = undefined;
  setState({
    project,
    past: r.history.past,
    future: r.history.future,
    editVersion: s.editVersion + 1,
    saveStatus: 'dirty',
    // back to where the change was made, so undoing a ja-JP override or a 16:9 pin is visible
    selection: sanitizeSelection(selection, project),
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

export function sanitizeSelection(sel: Selection, project: Project): Selection {
  const out: Selection = {};
  const beat = sel.beatId ? project.beats.find((b) => b.id === sel.beatId) : undefined;
  if (beat) out.beatId = beat.id;
  const conv = project.conversations.find((c) => c.id === sel.conversationId);
  if (conv) {
    out.conversationId = conv.id;
    if (sel.lineId && conv.lines.some((l) => l.id === sel.lineId)) out.lineId = sel.lineId;
  }
  if (sel.participantId && project.participants.some((p) => p.id === sel.participantId)) out.participantId = sel.participantId;
  if (sel.punchIn && !out.lineId && !sel.entrance && beat?.type === 'phone' && beat.punchIn) out.punchIn = true;
  if (sel.entrance && !out.lineId && !out.punchIn && beat?.type === 'phone') out.entrance = true;
  return out;
}

export function select(sel: Partial<Selection>, replace = false): void {
  const s = getState();
  if (!s.project) return;
  setState({ selection: sanitizeSelection(replace ? sel : { ...s.selection, ...sel }, s.project) });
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
