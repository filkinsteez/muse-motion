import { toast as sonner } from 'sonner';
import { create } from 'zustand';
import type { BubbleBox } from '../engine/contracts';
import type { FormatId, Locale, Project } from '../engine/schema';
import type { HistoryStep } from './history';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

export interface Selection {
  beatId?: string;
  conversationId?: string;
  lineId?: string;
  participantId?: string;
  /** True when the beat's Cut / Match / Zoom punch-in marker on the timeline is selected. */
  punchIn?: boolean;
  /** True when the phone beat's In (entrance) pill on the timeline is selected. */
  entrance?: boolean;
}

export interface Overlays {
  safeArea: boolean;
  characterZones: boolean;
}

export type ModalId = 'versions' | 'paste-script' | 'settings' | 'connections' | null;

export interface EditorState {
  project: Project | null;
  /** id the API addresses the open project by; differs from project.id for dev projects ('dev.<stem>') */
  projectKey: string | null;
  /** repo-relative path of the open project file (from GET /api/projects) */
  projectPath: string | null;
  loading: boolean;
  loadError: string | null;

  /** bumps on every user edit (incl. undo/redo); autosave compares it with savedVersion */
  editVersion: number;
  savedVersion: number;
  saveStatus: SaveStatus;
  saveError: string | null;
  lastSavedAt: number | null;

  past: HistoryStep[];
  future: HistoryStep[];

  selection: Selection;

  frame: number;
  playing: boolean;
  loopBeat: boolean;

  format: FormatId;
  locale: Locale;
  overlays: Overlays;
  timelineZoom: number;

  bubbleBoxes: BubbleBox[];

  modal: ModalId;
}

function storedOverlays(): Overlays {
  try {
    const o = JSON.parse(localStorage.getItem('muse.overlays') ?? '{}') as Partial<Overlays>;
    return { safeArea: o.safeArea !== false, characterZones: o.characterZones === true };
  } catch {
    return { safeArea: true, characterZones: false };
  }
}

function storedFormat(): FormatId {
  try {
    const f = localStorage.getItem('muse.format');
    return f === '16x9' || f === '4x5' ? f : '9x16';
  } catch {
    return '9x16';
  }
}

export const useEditor = create<EditorState>()(() => ({
  project: null,
  projectKey: null,
  projectPath: null,
  loading: false,
  loadError: null,

  editVersion: 0,
  savedVersion: 0,
  saveStatus: 'saved',
  saveError: null,
  lastSavedAt: null,

  past: [],
  future: [],

  selection: {},

  frame: 0,
  playing: false,
  loopBeat: false,

  format: storedFormat(),
  locale: 'en-US',
  overlays: storedOverlays(),
  timelineZoom: 1,

  bubbleBoxes: [],

  modal: null,
}));

export const getState = useEditor.getState;
export const setState = useEditor.setState;

/** Non-null project accessor for components rendered only when a project is open. */
export function useProject(): Project {
  const p = useEditor((s) => s.project);
  if (!p) throw new Error('No project open');
  return p;
}

useEditor.subscribe((s, prev) => {
  if (typeof localStorage === 'undefined') return;
  if (s.overlays !== prev.overlays) localStorage.setItem('muse.overlays', JSON.stringify(s.overlays));
  if (s.format !== prev.format) localStorage.setItem('muse.format', s.format);
});

export function toast(message: string, tone: 'info' | 'success' | 'error' = 'info', ms = 3200): void {
  const options = { duration: tone === 'error' ? Math.max(ms, 6000) : ms };
  if (tone === 'error') sonner.error(message, options);
  else if (tone === 'success') sonner.success(message, options);
  else sonner.info(message, options);
}
