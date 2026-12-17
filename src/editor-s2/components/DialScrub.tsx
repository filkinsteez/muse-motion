import { Slider as DialSlider } from 'dialkit';
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { parseSeconds } from '../../editor/ui/fields';
import { trackPointerDrag } from '../../editor/ui/pointerDrag';

export type DialUnit = 'px' | '%' | 's' | 'f' | '°' | '×';

const UNIT_CLASS: Record<DialUnit, string> = {
  px: 's2-dial-unit-px',
  '%': 's2-dial-unit-pct',
  s: 's2-dial-unit-s',
  f: 's2-dial-unit-f',
  '°': 's2-dial-unit-deg',
  '×': 's2-dial-unit-x',
};

/** Container that activates DialKit's dark theme tokens docked cleanly inside an inspector section. */
export function DialGroup({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="dialkit-root s2-dial-group" data-theme="dark" data-testid={testId}>
      {children}
    </div>
  );
}

/**
 * Controlled DialKit scrubbable parameter slider bound directly to Zustand state.
 * Auto-expands its visual range if the stage drags a value past the default bounds.
 */
export function DialScrub({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  mixed,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: DialUnit;
  /** Group edit where the selected items disagree: the readout says "Mixed" and the handle sits at `value`. */
  mixed?: boolean;
  onChange: (value: number) => void;
  testId?: string;
}) {
  const safeValue = Number.isFinite(value) ? value : min;
  const effMin = Math.min(min, safeValue);
  const effMax = Math.max(max, safeValue);
  return (
    <div
      className={`s2-dial-row ${unit ? UNIT_CLASS[unit] : ''} ${mixed ? 's2-dial-mixed' : ''}`}
      data-testid={testId}
      data-mixed={mixed || undefined}
    >
      <DialSlider
        label={label}
        value={safeValue}
        min={effMin}
        max={effMax}
        step={step}
        unit={unit}
        onChange={(next) => {
          if (next !== value) onChange(next);
        }}
      />
    </div>
  );
}

/**
 * DialKit scrubbable time slider stored as integer frames at `fps` and displayed in seconds (`0.00s`).
 * Rounds to integer frames cleanly and skips no-op updates to keep undo history crisp.
 */
export function DialSecondsScrub({
  label,
  frames,
  fps,
  minFrames = 0,
  maxFrames,
  mixed,
  onChange,
  testId,
}: {
  label: string;
  frames: number;
  fps: number;
  minFrames?: number;
  maxFrames: number;
  mixed?: boolean;
  onChange: (frames: number) => void;
  testId?: string;
}) {
  const safeMax = Math.max(minFrames + 1, maxFrames);
  const minSec = Number((minFrames / fps).toFixed(2));
  const maxSec = Number((safeMax / fps).toFixed(2));
  const valSec = Number((frames / fps).toFixed(2));
  return (
    <DialScrub
      label={label}
      value={valSec}
      min={minSec}
      max={maxSec}
      step={0.01}
      unit="s"
      mixed={mixed}
      testId={testId}
      onChange={(sec) => {
        const next = Math.max(minFrames, Math.min(safeMax, Math.round(sec * fps)));
        if (next !== frames) onChange(next);
      }}
    />
  );
}

/**
 * Compact scrubbable + typeable seconds field for header duration and script line In/Out times.
 * Accepts seconds ("1.25"), frames ("55f"), or timecode ("00:01:12").
 */
export function InlineSecondsField({
  frames,
  fps,
  min = 0,
  max = Infinity,
  placeholder,
  override,
  ariaLabel,
  testId,
  width = 44,
  onChange,
}: {
  frames: number | undefined;
  fps: number;
  min?: number;
  max?: number;
  placeholder?: string;
  override?: boolean;
  ariaLabel: string;
  testId?: string;
  width?: number;
  onChange: (frames: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const cancel = useRef(false);

  const fmt = (f: number) => (f / fps).toFixed(2);
  const shown = draft ?? (frames === undefined || Number.isNaN(frames) ? '' : fmt(frames));
  const clampFrame = (f: number) => Math.min(max, Math.max(min, Math.round(f)));

  const commit = (raw: string) => {
    setDraft(null);
    if (cancel.current) {
      cancel.current = false;
      return;
    }
    const trimmed = raw.trim();
    if (!trimmed) return;
    const parsed = parseSeconds(trimmed, fps);
    if (parsed === null || !Number.isFinite(parsed)) return;
    const next = clampFrame(parsed);
    if (next !== frames) onChange(next);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      cancel.current = true;
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const mult = e.shiftKey ? 10 : 1;
      const base = frames ?? 0;
      const next = clampFrame(base + mult * (e.key === 'ArrowUp' ? 1 : -1));
      if (next !== frames) onChange(next);
      setDraft(fmt(next));
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLInputElement>) => {
    if (focused || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const startX = e.clientX;
    const startFrames = frames ?? 0;
    let moved = false;
    trackPointerDrag(el, e.pointerId, {
      onMove: (ev) => {
        const dx = ev.clientX - startX;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const mult = ev.shiftKey ? 6 : 1;
        const next = clampFrame(startFrames + Math.round(dx / 3) * mult);
        if (next !== frames) onChange(next);
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        el.focus();
        el.select();
      },
    });
  };

  return (
    <div className={`s2-num-pill ${override ? 's2-num-pill-override' : ''}`}>
      <input
        type="text"
        inputMode="decimal"
        spellCheck={false}
        aria-label={ariaLabel}
        data-testid={testId}
        placeholder={placeholder}
        value={shown}
        style={{ width }}
        className={`s2-num-input ${!focused ? 's2-num-input-scrub' : ''}`}
        onPointerDown={onPointerDown}
        onFocus={(e) => {
          setFocused(true);
          setDraft(shown);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          setFocused(false);
          commit(e.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {!(frames === undefined && !focused) && <span className="s2-num-suffix">s</span>}
    </div>
  );
}

/** Auto-growing clean dark textarea styled to sit quietly inside Spectrum 2 panels. */
export function AutoTextArea({
  value,
  onChange,
  placeholder,
  ariaLabel,
  testId,
  lang,
  override,
  minRows = 2,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  lang?: string;
  override?: boolean;
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight + 2, minRows * 20)}px`;
  }, [value, minRows]);

  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-testid={testId}
      lang={lang}
      onChange={(e) => onChange(e.target.value)}
      className={`s2-textarea ${override ? 's2-textarea-override' : ''}`}
    />
  );
}
