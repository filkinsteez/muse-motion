import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { continueRender, delayRender } from '../../engine/readiness';
import type { FormatId, Locale } from '../../engine/schema';
import { langAttr } from '../../styles/text';
import type { BubbleSize } from '../layout/bubbleLayout';
import {
  blockStyle,
  labelStyle,
  MEASURE_ROOT_CLASS,
  MEASURE_ROOT_STYLE,
  notchedBadgeGeometry,
  notchedLabelStyle,
  pillStyle,
} from './bubbleStyle';
import { bubbleMetrics, type BubbleMetrics } from './metrics';
import type { BubbleSpec } from './specs';

/** Block size (label + pill) for layout, plus the pill box the renderer needs. */
export interface MeasuredBubble extends BubbleSize {
  pillWidth: number;
  pillHeight: number;
  /** Label line plus its gap above the pill; 0 without a label. */
  labelHeight: number;
}

export type MeasuredBubbles = Record<string, MeasuredBubble>;

const RULER_PX = 1000;

interface Props {
  specs: BubbleSpec[];
  format: FormatId;
  locale: Locale;
  /** Re-measure whenever this changes (see measureKey). */
  measureKey: string;
  onMeasured: (sizes: MeasuredBubbles) => void;
  /** Render mode: hold a delayRender handle until sizes are measured with settled fonts. */
  holdRender?: boolean;
  holdLabel?: string;
}

/**
 * Hidden copies of every bubble block, laid out with the same styles as the visible bubbles.
 * Each block is measured shrink-wrapped: the pill width is the widest wrapped line plus padding,
 * so multi-line bubbles don't keep the slack of their max width.
 */
export const BubbleMeasureLayer = memo(function BubbleMeasureLayer(props: Props) {
  const { specs, format, locale, measureKey, holdRender = false, holdLabel = 'bubble-measure' } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const onMeasuredRef = useRef(props.onMeasured);
  const handleRef = useRef<number | null>(null);
  const [fontEpoch, setFontEpoch] = useState(0);
  const m = bubbleMetrics(format);

  useLayoutEffect(() => {
    onMeasuredRef.current = props.onMeasured;
  });

  useLayoutEffect(() => {
    if (!holdRender) return;
    const handle = delayRender(holdLabel);
    handleRef.current = handle;
    return () => {
      if (handleRef.current === handle) {
        handleRef.current = null;
        continueRender(handle);
      }
    };
  }, [holdRender, holdLabel, measureKey]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    onMeasuredRef.current(measureBlocks(root, m));
    // Measuring forces layout, which starts loading any font faces the text needs.
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (!fonts || fonts.status === 'loaded') {
      if (handleRef.current !== null) {
        continueRender(handleRef.current);
        handleRef.current = null;
      }
      return;
    }
    let cancelled = false;
    void fonts.ready.then(() => {
      if (!cancelled) flushSync(() => setFontEpoch((e) => e + 1));
    });
    return () => {
      cancelled = true;
    };
  }, [measureKey, fontEpoch]);

  useEffect(() => {
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (!fonts) return;
    const onLoadingDone = () => setFontEpoch((e) => e + 1);
    fonts.addEventListener('loadingdone', onLoadingDone);
    return () => fonts.removeEventListener('loadingdone', onLoadingDone);
  }, []);

  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  const measureTree = (
    <div
      ref={rootRef}
      className={MEASURE_ROOT_CLASS}
      data-bubble-measure-layer=""
      lang={langAttr(locale)}
      aria-hidden
      style={
        portalTarget
          ? MEASURE_ROOT_STYLE
          : { ...MEASURE_ROOT_STYLE, position: 'absolute', left: 0, top: 0 }
      }
    >
      <div data-part="ruler" style={{ position: 'absolute', left: 0, top: 0, width: RULER_PX, height: RULER_PX }} />
      {specs.map((spec) => {
        const notched = Boolean(spec.label && spec.ownerAvatar);
        const geom = notched ? notchedBadgeGeometry(m) : null;
        return (
          <div
            key={spec.id}
            data-bubble-id={spec.id}
            data-notched={notched ? '1' : undefined}
            lang={langAttr(locale)}
            style={{
              ...blockStyle(notched ? 'left' : spec.align),
              position: 'absolute',
              left: 0,
              top: 0,
              width: 'max-content',
              maxWidth: spec.maxWidth,
            }}
          >
            {spec.label ? (
              <div
                data-part="label"
                style={notched ? notchedLabelStyle(m, spec.labelColor) : labelStyle(m, spec.align, spec.labelColor)}
              >
                <span>{spec.label}</span>
              </div>
            ) : null}
            <div
              data-part="pill"
              style={pillStyle(
                m,
                locale,
                spec.fill,
                spec.textColor,
                undefined,
                undefined,
                geom ? { top: geom.pillPadTop, bottom: geom.pillPadBottom } : undefined,
              )}
            >
              <span data-part="text">{spec.text}</span>
            </div>
          </div>
        );
      })}
    </div>
  );

  return portalTarget ? createPortal(measureTree, portalTarget) : measureTree;
});

/** Value equality check so redundant font re-measures never invalidate memoized bubble rects mid-beat. */
export function sameMeasuredBubbles(a: MeasuredBubbles, b: MeasuredBubbles): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const ma = a[k];
    const mb = b[k];
    if (
      !ma ||
      !mb ||
      ma.lineId !== mb.lineId ||
      ma.width !== mb.width ||
      ma.height !== mb.height ||
      ma.pillWidth !== mb.pillWidth ||
      ma.pillHeight !== mb.pillHeight ||
      ma.labelHeight !== mb.labelHeight
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Snaps an unscaled DOM measurement back to Chromium's 1/64 px LayoutUnit grid so float32 division
 * noise from an ancestor CSS `scale(...)` (editor stage zoom or TransitionWrap lens-warp) cannot push
 * an exact integer (e.g. `32` -> `32.0000104675`) across a `Math.ceil` or `Math.round` boundary and
 * cause parallel render pages to disagree by 1 px.
 */
export function snapLayoutUnit(px: number): number {
  return Math.round(px * 64) / 64;
}

export function measureBlocks(root: HTMLElement, m: BubbleMetrics): MeasuredBubbles {
  const out: MeasuredBubbles = {};
  // Client rects include ancestor transforms (the editor scales the stage; TransitionWrap scales beats);
  // divide them back out and snap every dimension to Chromium's 1/64 px LayoutUnit grid.
  const rulerRect = root.querySelector<HTMLElement>('[data-part="ruler"]')?.getBoundingClientRect();
  const scaleX = rulerRect && rulerRect.width > 0 ? rulerRect.width / RULER_PX : 1;
  const scaleY = rulerRect && rulerRect.height > 0 ? rulerRect.height / RULER_PX : scaleX;
  for (const node of Array.from(root.children) as HTMLElement[]) {
    const id = node.dataset.bubbleId;
    const pill = node.querySelector<HTMLElement>('[data-part="pill"]');
    const text = node.querySelector<HTMLElement>('[data-part="text"]');
    if (!id || !pill || !text) continue;
    const label = node.querySelector<HTMLElement>('[data-part="label"]');
    let textWidth = 0;
    for (const r of Array.from(text.getClientRects())) textWidth = Math.max(textWidth, r.width / scaleX);
    // Snap to Chromium's 1/64 px layout unit (drops scale float noise), then round up (+1px) so the
    // explicit width never re-wraps the text.
    const rawPillWidth = Math.ceil(snapLayoutUnit(textWidth)) + 1 + 2 * m.padX;
    const pillHeight = snapLayoutUnit(pill.getBoundingClientRect().height / scaleY);
    const labelWidth = label ? snapLayoutUnit(label.getBoundingClientRect().width / scaleX) : 0;

    if (node.dataset.notched === '1') {
      const geom = notchedBadgeGeometry(m);
      const pillWidth = Math.max(geom.minPillWidth, rawPillWidth);
      const headerRight = label ? geom.labelLeft + Math.ceil(labelWidth) : geom.badgeRight;
      out[id] = {
        lineId: id,
        width: Math.max(pillWidth, headerRight),
        height: geom.pillTop + pillHeight,
        pillWidth,
        pillHeight,
        labelHeight: geom.pillTop,
      };
      continue;
    }

    const measuredLabelH = label ? snapLayoutUnit(label.getBoundingClientRect().height / scaleY) : 0;
    const labelHeight = label ? Math.max(m.labelLineHeight, Math.ceil(measuredLabelH)) + m.labelGap : 0;
    out[id] = {
      lineId: id,
      width: Math.max(rawPillWidth, labelWidth),
      height: labelHeight + pillHeight,
      pillWidth: rawPillWidth,
      pillHeight,
      labelHeight,
    };
  }
  return out;
}
