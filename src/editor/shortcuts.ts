import {
  beginPointerGesture,
  canNudgeSelectedBubbles,
  clearDeviceOverlayGroup,
  commitBoundary,
  endPointerGesture,
  getTimeline,
  jumpToBeatEdge,
  lastFrame,
  nudgeSelectedBubbles,
  redo,
  seek,
  select,
  stepFrames,
  togglePlay,
  undo,
} from './actions';
import { toggleAssets } from './layout';
import { saveNow } from './persistence';
import { getState, setState } from './store';
import { splitAtPlayhead } from './timeline/beatOps';
import { zoomTimeline, type TimelineZoomCommand } from './timeline/zoom';

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'color', 'range', 'submit', 'reset', 'file']);
/** Held during drags for axis lock / scrub speed; they don't interrupt the gesture. */
const MODIFIER_KEYS = new Set(['Shift', 'Alt', 'Control', 'Meta', 'CapsLock']);
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type);
  return false;
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

function textField(target: EventTarget | null): TextField | null {
  const el = target as HTMLElement | null;
  if (el?.tagName === 'TEXTAREA') return el as HTMLTextAreaElement;
  if (el?.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el as HTMLInputElement).type)) return el as HTMLInputElement;
  return null;
}

/** Typing in the focused text field since it gained focus. */
export interface FieldSession {
  /** Value when the field gained focus. */
  baseline: string;
  /** Value after the latest input event; null until the user types. */
  lastInput: string | null;
  /** Browser undos not yet redone. */
  undone: number;
}

export function startSession(value: string): FieldSession {
  return { baseline: value, lastInput: null, undone: 0 };
}

export function trackInput(session: FieldSession, inputType: string, value: string): FieldSession {
  const undone = inputType === 'historyUndo' ? session.undone + 1 : inputType === 'historyRedo' ? Math.max(0, session.undone - 1) : 0;
  return { ...session, lastInput: value, undone };
}

/**
 * Whether the browser's text undo/redo should handle the key instead of the project history: only
 * while the field holds typing of its own. A value changed by code since the last keystroke (a number
 * nudge, an undo from outside) means the browser's text history no longer applies.
 */
export function fieldOwnsHistory(session: FieldSession, value: string, redo: boolean): boolean {
  if (session.lastInput === null || value !== session.lastInput) return false;
  return redo ? session.undone > 0 : value !== session.baseline;
}

/** e.key, or the physical letter on layouts whose ⌘-shortcuts report non-Latin keys. */
function shortcutKey(e: KeyboardEvent): string {
  const key = e.key.toLowerCase();
  if (/^[a-z]$/.test(key) || !/^Key[A-Z]$/.test(e.code)) return key;
  return e.code.slice(3).toLowerCase();
}

/** Whether the browser maps this combo to text undo/redo by itself. */
function isNativeHistoryCombo(e: KeyboardEvent, key: string, isRedo: boolean): boolean {
  if (IS_MAC) return e.metaKey && !e.ctrlKey && key === 'z';
  return e.ctrlKey && !e.metaKey && (key === 'z' || (isRedo && key === 'y'));
}

function timelineZoomCommand(key: string): TimelineZoomCommand | null {
  if (key === '=' || key === '+') return 'in';
  if (key === '-' || key === '_') return 'out';
  if (key === '0') return 'fit';
  return null;
}

function editPoints(): number[] {
  const s = getState();
  if (!s.project) return [0];
  const tl = getTimeline(s.project);
  return [
    ...new Set([
      0,
      ...tl.beats.map((b) => b.start),
      ...tl.deviceOverlays.map((o) => o.start),
      tl.durationFrames - 1,
    ]),
  ].sort((a, b) => a - b);
}

/** Installs keyboard shortcuts plus the focus/pointer tracking that groups edits into undo steps. */
export function installShortcuts(): () => void {
  let field: TextField | null = null;
  let session: FieldSession | null = null;

  const onFocusIn = (e: FocusEvent) => {
    commitBoundary();
    field = textField(e.target);
    session = field ? startSession(field.value) : null;
  };
  const onFocusOut = (e: FocusEvent) => {
    commitBoundary();
    if (e.target === field) {
      field = null;
      session = null;
    }
  };
  const onInput = (e: Event) => {
    if (field && session && e.target === field) session = trackInput(session, (e as InputEvent).inputType ?? '', field.value);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.isPrimary) beginPointerGesture();
  };
  const onPointerUp = (e: PointerEvent) => {
    if (e.isPrimary) endPointerGesture();
  };
  // keyboard and form input interrupt a gesture (e.g. a native <select> popup swallows pointerup)
  const onInterrupt = () => endPointerGesture();

  const onKey = (e: KeyboardEvent) => {
    if (!MODIFIER_KEYS.has(e.key)) endPointerGesture();
    const mod = e.metaKey || e.ctrlKey;
    const key = shortcutKey(e);

    if (mod && (key === 'z' || key === 'y')) {
      if (e.isComposing) return;
      const isRedo = key === 'y' || e.shiftKey;
      const active = document.activeElement;
      if (field && session && active === field && fieldOwnsHistory(session, field.value, isRedo)) {
        // the field still has its own typing to undo: let the browser's text undo handle it
        if (!isNativeHistoryCombo(e, key, isRedo)) {
          e.preventDefault();
          document.execCommand(isRedo ? 'redo' : 'undo');
        }
        return;
      }
      e.preventDefault();
      // blurring commits a half-typed draft (a no-op when nothing was typed) before the project undo
      if (isTypingTarget(active)) (active as HTMLElement).blur();
      if (isRedo) redo();
      else undo();
      return;
    }
    if (mod && key === 's') {
      e.preventDefault();
      if (isTypingTarget(document.activeElement)) (document.activeElement as HTMLElement).blur();
      void saveNow();
      return;
    }
    // ⌘B shows/hides the media bin; plain fields have no bold, so it works while typing too
    if (mod && !e.shiftKey && !e.altKey && key === 'b' && !(e.target as HTMLElement | null)?.isContentEditable) {
      e.preventDefault();
      toggleAssets();
      return;
    }
    // ⌘K cuts the clip under the playhead, as in Premiere; a half-typed field commits first
    if (mod && !e.shiftKey && !e.altKey && key === 'k' && !getState().modal) {
      e.preventDefault();
      if (isTypingTarget(document.activeElement)) (document.activeElement as HTMLElement).blur();
      splitAtPlayhead();
      return;
    }
    // ⌘+ / ⌘− zoom the timeline and ⌘0 fits it, in place of the browser's page zoom
    const zoomCommand = timelineZoomCommand(key);
    if (mod && !e.altKey && zoomCommand && !getState().modal && !isTypingTarget(e.target)) {
      if (zoomTimeline(zoomCommand)) e.preventDefault();
      return;
    }

    const s = getState();
    if (s.modal || !s.project) return;
    if (isTypingTarget(e.target)) return;
    if (mod || e.altKey) return;

    const target = e.target as HTMLElement | null;
    const inInteractiveWidget = !!target?.closest(
      '[role="slider"], [role="listbox"], [role="menu"], [role="menuitem"], [role="option"], [role="tablist"], [role="radiogroup"]',
    );
    const nudgeBubbles = !inInteractiveWidget && canNudgeSelectedBubbles(s);

    switch (e.key) {
      case ' ': {
        // Let open dropdowns/menus still accept Space on their items, but never let focused inspector
        // buttons / Spectrum 2 accordion headers hijack Space away from play/pause.
        if (target?.closest('[role="listbox"], [role="menu"], [role="menuitem"], [role="option"]')) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (target && target !== document.body && typeof target.blur === 'function') target.blur();
        togglePlay();
        break;
      }
      case 'Escape': {
        if (inInteractiveWidget) return;
        if (clearDeviceOverlayGroup()) {
          e.preventDefault();
        } else if (s.selectedLineIds.length > 0 || s.selection.lineId) {
          e.preventDefault();
          select({ beatId: s.selection.beatId, lineId: undefined, punchIn: undefined, entrance: undefined });
        }
        break;
      }
      case 'ArrowLeft':
        e.preventDefault();
        if (nudgeBubbles) nudgeSelectedBubbles(e.shiftKey ? -10 : -1, 0);
        else stepFrames(e.shiftKey ? -10 : -1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (nudgeBubbles) nudgeSelectedBubbles(e.shiftKey ? 10 : 1, 0);
        else stepFrames(e.shiftKey ? 10 : 1);
        break;
      case 'Home':
        e.preventDefault();
        setState({ playing: false });
        seek(0);
        break;
      case 'End':
        e.preventDefault();
        setState({ playing: false });
        seek(lastFrame(s.project));
        break;
      case 'ArrowUp': {
        e.preventDefault();
        if (nudgeBubbles) {
          nudgeSelectedBubbles(0, e.shiftKey ? -10 : -1);
          break;
        }
        const prev = [...editPoints()].reverse().find((f) => f < s.frame);
        setState({ playing: false });
        seek(prev ?? 0);
        break;
      }
      case 'ArrowDown': {
        e.preventDefault();
        if (nudgeBubbles) {
          nudgeSelectedBubbles(0, e.shiftKey ? 10 : 1);
          break;
        }
        const next = editPoints().find((f) => f > s.frame);
        setState({ playing: false });
        seek(next ?? lastFrame(s.project));
        break;
      }
      case '[':
        jumpToBeatEdge('start');
        break;
      case ']':
        jumpToBeatEdge('end');
        break;
      case 'l':
      case 'L':
        setState({ loopBeat: !s.loopBeat });
        break;
      default:
        break;
    }
  };

  window.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('input', onInput, true);
  document.addEventListener('change', onInterrupt, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerUp, true);
  window.addEventListener('blur', onInterrupt);
  return () => {
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    document.removeEventListener('input', onInput, true);
    document.removeEventListener('change', onInterrupt, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerUp, true);
    window.removeEventListener('blur', onInterrupt);
  };
}
