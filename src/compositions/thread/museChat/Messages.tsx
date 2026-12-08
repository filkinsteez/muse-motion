import type { CSSProperties, JSX } from 'react';
import type { Locale } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { typingDot } from '../animation';
import { MuseAvatar } from './Chrome';
import type { RowFrame } from './timeline';
import { AGENT_ROW, type AvatarCrop, BUBBLE, BUBBLE_FONT_FEATURES, COLORS, LINE_HEIGHT, SCREEN, SLOT, TYPE, TYPING_BUBBLE } from './tokens';

// One-line agent bubble height; the typing bubble matches it so the reveal does not jump.
export const TYPING_ROW_HEIGHT = LINE_HEIGHT + AGENT_ROW.paddingY * 2;

const bubbleText = (locale: Locale): CSSProperties => ({
  margin: 0,
  ...TYPE.body,
  color: COLORS.textPrimary,
  fontFeatureSettings: BUBBLE_FONT_FEATURES,
  whiteSpace: 'pre-wrap',
  ...localeTextStyle(locale),
});

function rowStyle(anim: RowFrame, y: number, origin: 'left' | 'right'): CSSProperties {
  return {
    position: 'absolute',
    left: 0,
    top: 0,
    width: SCREEN.width,
    boxSizing: 'border-box',
    padding: `0 ${SLOT.paddingX}px`,
    display: 'flex',
    justifyContent: origin === 'right' ? 'flex-end' : 'flex-start',
    alignItems: 'flex-end',
    gap: AGENT_ROW.gap,
    visibility: anim.visible ? undefined : 'hidden',
    opacity: anim.opacity,
    transformOrigin: `${origin === 'right' ? SCREEN.width - SLOT.paddingX : SLOT.paddingX}px 100%`,
    transform: `translateY(${y + anim.riseY}px) scale(${anim.scale})`,
  };
}

// Figma "User Bubble": right-aligned, up to 280px wide.
export function UserRow(props: { text: string; anim: RowFrame; y: number; locale: Locale }): JSX.Element {
  return (
    <div data-thread-row="" data-musechat-row="user" style={rowStyle(props.anim, props.y, 'right')}>
      <div
        style={{
          maxWidth: BUBBLE.maxWidth,
          boxSizing: 'border-box',
          padding: `${BUBBLE.paddingY}px ${BUBBLE.paddingX}px`,
          borderRadius: BUBBLE.radius,
          background: COLORS.userBubble,
        }}
      >
        <p style={bubbleText(props.locale)}>{props.text}</p>
      </div>
    </div>
  );
}

function TypingBubbleDots(props: { elapsed: number; fps: number }): JSX.Element {
  return (
    <div aria-hidden style={{ height: LINE_HEIGHT, display: 'flex', alignItems: 'center', gap: TYPING_BUBBLE.dotGap }}>
      {[0, 1, 2].map((i) => {
        const dot = typingDot(props.elapsed, i, props.fps);
        return (
          <span
            key={i}
            style={{
              width: TYPING_BUBBLE.dotSize,
              height: TYPING_BUBBLE.dotSize,
              borderRadius: TYPING_BUBBLE.dotSize,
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

// Figma "Jolly reply": the Muse's avatar beside a grey bubble. Long replies wrap (Figma's one-line bubble is
// capped at 44px), keeping the avatar on the last line.
export function AgentRow(props: {
  text: string;
  anim: RowFrame;
  y: number;
  locale: Locale;
  fps: number;
  avatarSrc: string;
  avatarCrop?: AvatarCrop;
}): JSX.Element {
  const { anim } = props;
  return (
    <div data-thread-row="" data-musechat-row="agent" style={rowStyle(anim, props.y, 'left')}>
      <MuseAvatar
        src={props.avatarSrc}
        size={AGENT_ROW.avatar}
        crop={props.avatarCrop}
        style={{ marginBottom: (TYPING_ROW_HEIGHT - AGENT_ROW.avatar) / 2 }}
      />
      <div
        style={{
          maxWidth: AGENT_ROW.maxWidth,
          minWidth: 0,
          boxSizing: 'border-box',
          padding: `${AGENT_ROW.paddingY}px ${BUBBLE.paddingX}px`,
          borderRadius: BUBBLE.radius,
          background: COLORS.agentBubble,
        }}
      >
        {anim.typing ? (
          <TypingBubbleDots elapsed={anim.typingElapsed} fps={props.fps} />
        ) : (
          <p style={bubbleText(props.locale)}>{props.text}</p>
        )}
      </div>
    </div>
  );
}
