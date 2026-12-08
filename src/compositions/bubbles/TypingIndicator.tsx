import type { Anchor } from '../../engine/schema';
import type { BubbleMetrics } from './metrics';

/** Three-dot pill shown before a typed line; `frame` counts from the indicator's first frame. */
export function TypingIndicator(props: {
  m: BubbleMetrics;
  frame: number;
  fps: number;
  fill: string;
  color: string;
  align: Anchor['align'];
  opacity: number;
}) {
  const { m, frame, fps, fill, color, align, opacity } = props;
  const period = Math.max(1, Math.round(fps * 0.75));
  const side =
    align === 'right' ? { right: 0 } : align === 'center' ? { left: '50%', transform: 'translateX(-50%)' } : { left: 0 };
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        ...side,
        width: m.typingWidth,
        height: m.typingHeight,
        borderRadius: m.typingHeight / 2,
        background: fill,
        opacity,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: m.dotGap,
        boxSizing: 'border-box',
      }}
    >
      {[0, 1, 2].map((i) => {
        const s = 0.5 + 0.5 * Math.sin((2 * Math.PI * frame) / period - (i * Math.PI) / 3);
        return (
          <span
            key={i}
            style={{
              display: 'block',
              flex: 'none',
              width: m.dotSize,
              height: m.dotSize,
              borderRadius: '50%',
              background: color,
              opacity: 0.3 + 0.7 * s,
              transform: `translateY(${(-s * m.dotSize * 0.45).toFixed(2)}px)`,
            }}
          />
        );
      })}
    </div>
  );
}
