import type { JSX } from 'react';
import { typingDot } from './animation';
import { ANIMATION, BODY_LINE_HEIGHT, COLORS } from './tokens';

// Not in the Figma frame: a neutral three-dot indicator for lines with `typing`.
export function TypingDots(props: { elapsedFrames: number; fps: number }): JSX.Element {
  return (
    <div
      data-thread-typing=""
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        height: BODY_LINE_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        gap: ANIMATION.typingDotGap,
      }}
    >
      {[0, 1, 2].map((i) => {
        const dot = typingDot(props.elapsedFrames, i, props.fps);
        return (
          <span
            key={i}
            style={{
              display: 'block',
              width: ANIMATION.typingDotSize,
              height: ANIMATION.typingDotSize,
              borderRadius: ANIMATION.typingDotSize,
              background: COLORS.textSecondary,
              opacity: dot.opacity,
              transform: `translateY(${dot.offsetY}px)`,
            }}
          />
        );
      })}
    </div>
  );
}
