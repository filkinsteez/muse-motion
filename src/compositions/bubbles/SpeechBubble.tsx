import { BUBBLE_EXIT_FRAMES, BUBBLE_REVEAL_FRAMES } from '../../engine/defaults';
import { clamp, EASINGS, interpolate } from '../../engine/easing';
import type { FormatId, Frame, Locale, Rect } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { langAttr } from '../../styles/text';
import { lineVisibleFrom } from '../layout/bubbleLayout';
import type { MeasuredBubble } from './BubbleMeasureLayer';
import { blockStyle, labelStyle, pillStyle } from './bubbleStyle';
import { bubbleMetrics, pillRadius } from './metrics';
import type { BubbleSpec } from './specs';
import { TypingIndicator } from './TypingIndicator';

/** Frames over which the typing dots fade out beneath the incoming text pill. */
const TYPING_HANDOFF_FRAMES = 4;

/** Eased reveal; the start frame already shows the first step so a cue is visible on its in-frame. */
export function revealProgress(frame: Frame, start: Frame): number {
  return EASINGS.easeOutCubic(clamp((frame - start + 1) / BUBBLE_REVEAL_FRAMES, 0, 1));
}

/** Fade over BUBBLE_EXIT_FRAMES ending at outFrame; lines that run to the beat's end cut with it. */
export function exitOpacity(frame: Frame, outFrame: Frame, beatDuration: Frame): number {
  if (outFrame >= beatDuration) return 1;
  return interpolate(frame, [outFrame - BUBBLE_EXIT_FRAMES, outFrame], [1, 0]);
}

export function SpeechBubble(props: {
  line: ResolvedLine;
  spec: BubbleSpec;
  measured: MeasuredBubble;
  rect: Rect;
  /** Beat-relative frame. */
  frame: Frame;
  beatDuration: Frame;
  format: FormatId;
  locale: Locale;
  fps: number;
}) {
  const { line, spec, measured, rect, frame, beatDuration, format, locale, fps } = props;
  const start = lineVisibleFrom(line);
  if (frame < start || frame >= line.outFrame) return null;

  const m = bubbleMetrics(format);
  const blockIn = revealProgress(frame, start);
  const opacity = blockIn * exitOpacity(frame, line.outFrame, beatDuration);
  const textIn = line.typing ? (frame >= line.inFrame ? revealProgress(frame, line.inFrame) : 0) : 1;
  const typingOpacity = line.typing ? 1 - clamp((frame - line.inFrame + 1) / TYPING_HANDOFF_FRAMES, 0, 1) : 0;
  const radius = pillRadius(measured.pillWidth, measured.pillHeight, m);

  return (
    <div
      data-bubble-line={line.id}
      lang={langAttr(locale)}
      style={{
        ...blockStyle(spec.align),
        position: 'absolute',
        left: rect.x,
        top: rect.y,
        width: rect.width,
        opacity,
        transform: blockIn < 1 ? `translateY(${((1 - blockIn) * m.rise).toFixed(2)}px)` : undefined,
      }}
    >
      {spec.label ? <div style={labelStyle(m, spec.align, spec.labelColor)}>{spec.label}</div> : null}
      <div style={{ position: 'relative', flex: 'none', width: measured.pillWidth, height: measured.pillHeight }}>
        {typingOpacity > 0 ? (
          <TypingIndicator
            m={m}
            frame={frame - start}
            fps={fps}
            fill={spec.fill}
            color={spec.textColor}
            align={spec.align}
            opacity={typingOpacity}
          />
        ) : null}
        {textIn > 0 ? (
          <div
            style={{
              ...pillStyle(m, locale, spec.fill, spec.textColor, measured.pillWidth, radius),
              position: 'absolute',
              left: 0,
              top: 0,
              opacity: textIn,
              transform: textIn < 1 ? `translateY(${((1 - textIn) * m.rise).toFixed(2)}px)` : undefined,
            }}
          >
            <span>{line.text}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
