import type { FormatId, Locale, Project } from '../engine/schema';
import type { Selection } from './store';

export const HISTORY_LIMIT = 100;

/** The view an edit was made in. Undo/redo bring it back so the change is visible. */
export interface EditContext {
  selection: Selection;
  locale: Locale;
  format: FormatId;
}

export interface HistoryStep {
  before: Project;
  after: Project;
  /** Context when the step started; undo restores it. */
  contextBefore: EditContext;
  /** Context after the step's latest edit; redo restores it. */
  contextAfter: EditContext;
}

export interface History {
  past: HistoryStep[];
  future: HistoryStep[];
  /** Coalescing token of the step on top of `past` while it can still absorb edits. */
  open?: string;
}

export interface Edit {
  before: Project;
  after: Project;
  contextBefore: EditContext;
  contextAfter: EditContext;
}

/** Content equality; revision and updatedAt belong to the file on disk, not to the edit history. */
export function sameContent(a: Project, b: Project): boolean {
  return JSON.stringify({ ...a, revision: 0, updatedAt: '' }) === JSON.stringify({ ...b, revision: 0, updatedAt: '' });
}

/**
 * Records an edit. An edit whose token matches the open step merges into it, so a drag or a typing
 * session is one step; a merge that lands back on the step's starting content drops the step.
 */
export function record(h: History, edit: Edit, token?: string): History {
  const top = h.past[h.past.length - 1];
  if (token !== undefined && token === h.open && top) {
    if (sameContent(top.before, edit.after)) return { past: h.past.slice(0, -1), future: [], open: undefined };
    return { past: [...h.past.slice(0, -1), { ...top, after: edit.after, contextAfter: edit.contextAfter }], future: [], open: token };
  }
  return { past: [...h.past, { ...edit }].slice(-HISTORY_LIMIT), future: [], open: token };
}

/** Ends coalescing: the next edit starts a new step. */
export function seal(h: History): History {
  return h.open === undefined ? h : { ...h, open: undefined };
}

export interface Restore {
  history: History;
  project: Project;
  context: EditContext;
}

export function undo(h: History): Restore | null {
  const step = h.past[h.past.length - 1];
  if (!step) return null;
  return {
    history: { past: h.past.slice(0, -1), future: [step, ...h.future].slice(0, HISTORY_LIMIT) },
    project: step.before,
    context: step.contextBefore,
  };
}

export function redo(h: History): Restore | null {
  const step = h.future[0];
  if (!step) return null;
  return {
    history: { past: [...h.past, step].slice(-HISTORY_LIMIT), future: h.future.slice(1) },
    project: step.after,
    context: step.contextAfter,
  };
}
