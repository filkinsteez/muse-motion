import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { continueRender, delayRender } from '../../engine/readiness';
import type { FormatId, Locale } from '../../engine/schema';
import { langAttr } from '../../styles/text';
import type { BubbleSize } from '../layout/bubbleLayout';
import { blockStyle, labelStyle, pillStyle } from './bubbleStyle';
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

  return (
    <div
      ref={rootRef}
      aria-hidden
      style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, overflow: 'visible', visibility: 'hidden', pointerEvents: 'none' }}
    >
      <div data-part="ruler" style={{ position: 'absolute', left: 0, top: 0, width: RULER_PX, height: 0 }} />
      {specs.map((spec) => (
        <div
          key={spec.id}
          data-bubble-id={spec.id}
          lang={langAttr(locale)}
          style={{ ...blockStyle(spec.align), position: 'absolute', left: 0, top: 0, width: 'max-content', maxWidth: spec.maxWidth }}
        >
          {spec.label ? (
            <div data-part="label" style={labelStyle(m, spec.align, spec.labelColor)}>
              {spec.label}
            </div>
          ) : null}
          <div data-part="pill" style={pillStyle(m, locale, spec.fill, spec.textColor)}>
            <span data-part="text">{spec.text}</span>
          </div>
        </div>
      ))}
    </div>
  );
});

function measureBlocks(root: HTMLElement, m: BubbleMetrics): MeasuredBubbles {
  const out: MeasuredBubbles = {};
  // Client rects include ancestor transforms (the editor scales the stage); divide them back out.
  const ruler = root.querySelector<HTMLElement>('[data-part="ruler"]')?.getBoundingClientRect().width ?? 0;
  const scale = ruler > 0 ? ruler / RULER_PX : 1;
  for (const node of Array.from(root.children) as HTMLElement[]) {
    const id = node.dataset.bubbleId;
    const pill = node.querySelector<HTMLElement>('[data-part="pill"]');
    const text = node.querySelector<HTMLElement>('[data-part="text"]');
    if (!id || !pill || !text) continue;
    const label = node.querySelector<HTMLElement>('[data-part="label"]');
    let textWidth = 0;
    for (const r of Array.from(text.getClientRects())) textWidth = Math.max(textWidth, r.width / scale);
    // Snap to Chromium's 1/64 px layout unit (drops scale float noise), then round up (+1px) so the
    // explicit width never re-wraps the text.
    const pillWidth = Math.ceil(Math.round(textWidth * 64) / 64) + 1 + 2 * m.padX;
    const pillHeight = pill.getBoundingClientRect().height / scale;
    const labelWidth = label ? label.getBoundingClientRect().width / scale : 0;
    const labelHeight = label ? m.labelLineHeight + m.labelGap : 0;
    out[id] = {
      lineId: id,
      width: Math.max(pillWidth, labelWidth),
      height: labelHeight + pillHeight,
      pillWidth,
      pillHeight,
      labelHeight,
    };
  }
  return out;
}
