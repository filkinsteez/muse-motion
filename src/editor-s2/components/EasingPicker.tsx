import { Picker, PickerItem } from '@react-spectrum/s2';
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  clamp,
  CUBIC_BEZIER_Y_RANGE,
  easingBezier,
  formatCubicBezier,
  parseCubicBezier,
  type CubicBezierPoints,
} from '../../engine/easing';
import type { CubicBezierEasing, Easing } from '../../engine/schema';
import { trackPointerDrag } from '../../editor/ui/pointerDrag';
import {
  constrainToLine,
  EASING_IDS,
  easingLabel,
  easingPath,
  easingPlot,
  easingTimingFunction,
  isEasingPreset,
  type CurveBounds,
  type CurvePoint,
  type PlotRect,
} from './easingCurve';

export type EasingGraphSize = 'thumb' | 'preview';

/** What changed the easing: a preset picked from the menu, or the curve reshaped by its handles or values. */
export type EasingChangeSource = 'preset' | 'curve';

interface GraphSpec {
  width: number;
  height: number;
  plot: PlotRect;
  dotRadius: number;
  /** The visible graph box, when drawn. The editable preview keeps headroom outside it for overshooting handles. */
  frame?: PlotRect;
  /** x of a vertical rail whose dot replays only the progress, i.e. what the viewer actually sees move. */
  railX?: number;
}

/**
 * Fits the longest label (about 7px per character at the menu's 12px medium) beside its thumbnail on one line, so
 * labels of easings added later never truncate. The menu grows leftward from the trigger.
 */
const MENU_WIDTH = Math.max(228, 110 + Math.max(...EASING_IDS.map((id) => easingLabel(id).length)) * 7);

/** Menu key of the current custom curve; never a preset name. */
const CUSTOM_KEY = 'custom';

/**
 * Progress band a handle can be dragged within: enough overshoot for back-style curves while the handle stays near
 * the graph. Typed values may use the full `CUBIC_BEZIER_Y_RANGE`.
 */
const HANDLE_PROGRESS_RANGE = { min: -0.5, max: 1.5 };
/**
 * Empty space above and below the preview's graph box, so a handle at the edge of `HANDLE_PROGRESS_RANGE` stays clear
 * of the picker above and the values below instead of covering them.
 */
const PREVIEW_HEADROOM = 16;
const HANDLE_HIT_RADIUS = 9;
const HANDLE_KNOB_RADIUS = 3.5;

type Handle = 1 | 2;
type PointIndex = 0 | 1 | 2 | 3;

const POINT_LABELS: Record<PointIndex, string> = { 0: 'P1 x', 1: 'P1 y', 2: 'P2 x', 3: 'P2 y' };

function withPoint(points: CubicBezierPoints, index: PointIndex, value: number): CubicBezierPoints {
  const next: [number, number, number, number] = [...points];
  next[index] = value;
  return next;
}

/** Clamp range for a dragged or scrubbed value, widened to include where it started so nothing jumps on grab. */
function dragRange(index: PointIndex, start: number): { min: number; max: number } {
  if (index % 2 === 0) return { min: 0, max: 1 };
  return { min: Math.min(HANDLE_PROGRESS_RANGE.min, start), max: Math.max(HANDLE_PROGRESS_RANGE.max, start) };
}

function graphSpec(size: EasingGraphSize): GraphSpec {
  switch (size) {
    case 'thumb':
      return { width: 36, height: 16, plot: { x: 2, y: 2, width: 32, height: 12 }, dotRadius: 1.75 };
    case 'preview':
      return {
        width: 185,
        height: 72 + 2 * PREVIEW_HEADROOM,
        plot: { x: 9, y: 8 + PREVIEW_HEADROOM, width: 150, height: 56 },
        dotRadius: 3,
        frame: { x: 0.5, y: PREVIEW_HEADROOM + 0.5, width: 184, height: 71 },
        railX: 173,
      };
    default: {
      const unhandled: never = size;
      throw new Error(`Unknown easing graph size: ${String(unhandled)}`);
    }
  }
}

/**
 * Progress-vs-time graph sampled from the easing function itself, with the linear diagonal for reference.
 * Hovering it (or its menu option) plays a dot along the curve at the easing's real speed. With `onShape`, two
 * bezier handles (P1, P2) can be dragged to reshape the curve; a preset starts from its bezier equivalent. Holding
 * Shift keeps a handle on the line through its anchor, so it only lengthens or shortens.
 */
export function EasingGraph({
  easing,
  size,
  onShape,
}: {
  easing: Easing;
  size: EasingGraphSize;
  onShape?: (easing: CubicBezierEasing) => void;
}) {
  const { width, height, plot: rect, dotRadius, frame, railX } = graphSpec(size);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<Handle | null>(null);
  const plot = easingPlot(rect);
  const x0 = plot.x(0);
  const y0 = plot.y(0);
  const x1 = plot.x(1);
  const y1 = plot.y(1);
  const points = onShape ? easingBezier(easing) : null;
  const style = {
    '--easing-dx': `${x1 - x0}px`,
    '--easing-dy': `${y1 - y0}px`,
    '--easing-timing': easingTimingFunction(easing),
  } as CSSProperties;

  const startDrag = (handle: Handle, e: ReactPointerEvent<SVGGElement>) => {
    const svg = svgRef.current;
    if (!svg || !points || !onShape || e.button !== 0) return;
    const box = svg.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    e.preventDefault();
    const toCurve = (ev: { clientX: number; clientY: number }) => ({
      t: plot.time(((ev.clientX - box.left) / box.width) * width),
      p: plot.progress(((ev.clientY - box.top) / box.height) * height),
    });
    const xi: PointIndex = handle === 1 ? 0 : 2;
    const yi: PointIndex = handle === 1 ? 1 : 3;
    const anchor: CurvePoint = handle === 1 ? { t: 0, p: 0 } : { t: 1, p: 1 };
    const bounds: CurveBounds = { t: dragRange(xi, points[xi]), p: dragRange(yi, points[yi]) };
    const pixelsPerUnit: CurvePoint = {
      t: (x1 - x0) * (box.width / width),
      p: (y0 - y1) * (box.height / height),
    };
    // Each Shift press or release restarts the drag from where the handle is, so switching modes never jumps.
    let current: CurvePoint = { t: points[xi], p: points[yi] };
    let base = current;
    let grab = toCurve(e);
    let last = grab;
    let straight = false;
    setDragging(handle);
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        const at = toCurve(ev);
        if (ev.shiftKey !== straight) {
          straight = ev.shiftKey;
          base = current;
          grab = last;
        }
        last = at;
        const free: CurvePoint = {
          t: clamp(base.t + at.t - grab.t, bounds.t.min, bounds.t.max),
          p: clamp(base.p + at.p - grab.p, bounds.p.min, bounds.p.max),
        };
        const direction = { t: base.t - anchor.t, p: base.p - anchor.p };
        current = straight ? constrainToLine(anchor, direction, free, bounds, pixelsPerUnit) : free;
        onShape(formatCubicBezier(withPoint(withPoint(points, xi, current.t), yi, current.p)));
      },
      onEnd: () => setDragging(null),
    });
  };

  return (
    <svg
      ref={svgRef}
      className={`s2-easing-graph s2-easing-graph-${size} ${points ? 's2-easing-graph-editable' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      style={style}
      aria-hidden="true"
      focusable="false"
      data-easing={easing}
      data-dragging={dragging ?? undefined}
    >
      {frame && <rect className="s2-easing-frame" x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={4} />}
      <line className="s2-easing-linear" x1={x0} y1={y0} x2={x1} y2={y1} />
      {points && (
        <>
          <line className="s2-easing-handle-line" x1={x0} y1={y0} x2={plot.x(points[0])} y2={plot.y(points[1])} />
          <line className="s2-easing-handle-line" x1={x1} y1={y1} x2={plot.x(points[2])} y2={plot.y(points[3])} />
        </>
      )}
      <path className="s2-easing-curve" d={easingPath(easing, plot)} />
      {railX !== undefined && (
        <>
          <line className="s2-easing-rail" x1={railX} y1={y0} x2={railX} y2={y1} />
          <circle className="s2-easing-dot s2-easing-progress" cx={railX} cy={y0} r={dotRadius} />
        </>
      )}
      <g className="s2-easing-time">
        <circle className="s2-easing-dot s2-easing-progress" cx={x0} cy={y0} r={dotRadius} />
      </g>
      {points &&
        ([1, 2] as const).map((handle) => {
          const cx = plot.x(points[handle === 1 ? 0 : 2]);
          const cy = plot.y(points[handle === 1 ? 1 : 3]);
          return (
            <g
              key={handle}
              className="s2-easing-handle"
              data-handle={handle}
              data-active={dragging === handle || undefined}
              onPointerDown={(e) => startDrag(handle, e)}
            >
              <circle className="s2-easing-handle-hit" cx={cx} cy={cy} r={HANDLE_HIT_RADIUS} />
              <circle className="s2-easing-handle-knob" cx={cx} cy={cy} r={HANDLE_KNOB_RADIUS} />
            </g>
          );
        })}
    </svg>
  );
}

/**
 * One control-point value: drag sideways to scrub (0.01 per 2px, Shift for 0.1), click to type. Typing or pasting
 * all four values (`0.34, 1.56, 0.64, 1` or a whole `cubic-bezier(...)`) sets the full curve.
 */
function BezierValueField({
  points,
  index,
  onShape,
  testId,
}: {
  points: CubicBezierPoints;
  index: PointIndex;
  onShape: (easing: CubicBezierEasing) => void;
  testId: string;
}) {
  /** Text typed since focus; null shows the live value, so a handle drag while focused is never overwritten. */
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const cancel = useRef(false);
  const value = points[index];
  const shown = draft ?? value.toFixed(2);
  const typedRange = index % 2 === 0 ? { min: 0, max: 1 } : CUBIC_BEZIER_Y_RANGE;

  const set = (next: number, range: { min: number; max: number }) => {
    const clamped = clamp(next, range.min, range.max);
    if (clamped !== value) onShape(formatCubicBezier(withPoint(points, index, clamped)));
  };

  const commit = () => {
    setDraft(null);
    if (cancel.current || draft === null) {
      cancel.current = false;
      return;
    }
    const trimmed = draft.trim();
    if (!trimmed) return;
    const all = parseCubicBezier(trimmed.startsWith('cubic-bezier') ? trimmed : `cubic-bezier(${trimmed})`);
    if (all) {
      onShape(formatCubicBezier(all));
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) set(parsed, typedRange);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      cancel.current = true;
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setDraft(null);
      set(Math.round((value + (e.shiftKey ? 0.1 : 0.01) * (e.key === 'ArrowUp' ? 1 : -1)) * 100) / 100, typedRange);
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLInputElement>) => {
    if (focused || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const startX = e.clientX;
    const range = dragRange(index, value);
    let moved = false;
    trackPointerDrag(el, e.pointerId, {
      onMove: (ev) => {
        const dx = ev.clientX - startX;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const next = clamp(Math.round((value + Math.round(dx / 2) * (ev.shiftKey ? 0.1 : 0.01)) * 100) / 100, range.min, range.max);
        onShape(formatCubicBezier(withPoint(points, index, next)));
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        el.focus();
        el.select();
      },
    });
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      spellCheck={false}
      aria-label={`Easing ${POINT_LABELS[index]}`}
      title={POINT_LABELS[index]}
      data-testid={`${testId}-${index}`}
      value={shown}
      className={`s2-easing-value ${focused ? '' : 's2-easing-value-scrub'}`}
      onPointerDown={onPointerDown}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * Inspector row: an easing Picker whose options show their curves, the selected curve graphed below it with draggable
 * bezier handles, and its four control-point values. Reshaping a preset turns it into a custom curve, which the
 * picker lists as "Custom" until a preset is picked again.
 */
export function EasingField({
  value,
  onChange,
  ariaLabel,
  testId,
  label = 'Easing',
  mixed,
}: {
  value: Easing;
  onChange: (easing: Easing, source: EasingChangeSource) => void;
  ariaLabel: string;
  testId: string;
  label?: string;
  /** Group edit where the selected items disagree: the picker reads "Mixed" and `value`'s graph is dimmed. */
  mixed?: boolean;
}) {
  const custom = !isEasingPreset(value);
  const options: { id: string; easing: Easing }[] = [
    ...(custom ? [{ id: CUSTOM_KEY, easing: value }] : []),
    ...EASING_IDS.map((id) => ({ id, easing: id })),
  ];
  const shape = (easing: CubicBezierEasing) => onChange(easing, 'curve');
  const points = easingBezier(value);
  return (
    <div className="s2-row s2-easing-row">
      <span className="s2-row-label">{label}</span>
      <div className="s2-easing-control">
        <Picker
          aria-label={ariaLabel}
          size="S"
          selectedKey={mixed ? null : custom ? CUSTOM_KEY : value}
          placeholder="Mixed"
          onSelectionChange={(k) => {
            if (isEasingPreset(k)) onChange(k, 'preset');
          }}
          align="end"
          menuWidth={MENU_WIDTH}
          UNSAFE_style={{ width: '100%' }}
          data-testid={testId}
        >
          {options.map(({ id, easing }) => (
            <PickerItem key={id} id={id} textValue={easingLabel(easing)}>
              <EasingGraph easing={easing} size="thumb" />
              <span className="s2-easing-option-label" data-slot="label">
                {easingLabel(easing)}
              </span>
            </PickerItem>
          ))}
        </Picker>
        <span className={`s2-easing-preview ${mixed ? 's2-easing-preview-mixed' : ''}`} data-testid={`${testId}-graph`}>
          <EasingGraph easing={value} size="preview" onShape={shape} />
        </span>
        <div
          className={`s2-easing-values ${custom ? '' : 's2-easing-values-preset'} ${mixed ? 's2-easing-preview-mixed' : ''}`}
          data-testid={`${testId}-values`}
        >
          {([0, 1, 2, 3] as const).map((index) => (
            <BezierValueField key={index} points={points} index={index} onShape={shape} testId={`${testId}-value`} />
          ))}
        </div>
      </div>
    </div>
  );
}