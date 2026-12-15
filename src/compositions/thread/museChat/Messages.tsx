import type { CSSProperties, JSX } from 'react';
import type { Locale } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { typingDot } from '../animation';
import { MuseAvatar } from './Chrome';
import type { RowFrame } from './timeline';
import {
  AGENT_ROW,
  type AvatarCrop,
  BUBBLE,
  BUBBLE_FONT_FEATURES,
  COLORS,
  EYEBROW,
  LINE_HEIGHT,
  SCREEN,
  SLOT,
  TYPE,
  TYPING_BUBBLE,
} from './tokens';

// One-line agent bubble height; the typing bubble matches it so the reveal does not jump.
export const TYPING_ROW_HEIGHT = LINE_HEIGHT + AGENT_ROW.paddingY * 2;

const bubbleText = (locale: Locale, color?: string): CSSProperties => ({
  margin: 0,
  ...TYPE.body,
  color: color ?? COLORS.textPrimary,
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

// Crisp vector thumbs-up for standalone 👍 reactions so Apple Color Emoji bitmap strikes never snap or jitter
// during Phone3D's continuous matrix3d scale/zoom animations.
function VectorThumbsUp(props: { rawText: string }): JSX.Element {
  return (
    <span
      data-musechat-vector-emoji="thumbs-up"
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: LINE_HEIGHT,
        verticalAlign: 'middle',
      }}
    >
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
        <path
          d="M9.6 10.2V5.6C9.6 4.16 10.56 3 11.75 3C12.5 3 13.05 3.6 13.05 4.45V7.9C13.05 8.5 13.45 9 14.05 9H18.15C19.55 9 20.6 10.2 20.38 11.58L19.45 17.4C19.22 18.88 17.95 20 16.45 20H9.6C8.6 20 7.8 19.2 7.8 18.2V11.8C7.8 10.9 8.6 10.2 9.6 10.2Z"
          fill="#FFCA28"
          stroke="#E59819"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <rect
          x="3.6"
          y="10.2"
          width="4.2"
          height="9.8"
          rx="1.5"
          fill="#FFE082"
          stroke="#E59819"
          strokeWidth="1.2"
        />
        <path d="M14.2 12.1H18.8" stroke="#E59819" strokeWidth="1" strokeLinecap="round" opacity="0.55" />
        <path d="M14.2 15H18.4" stroke="#E59819" strokeWidth="1" strokeLinecap="round" opacity="0.55" />
        <path d="M14.2 17.8H17.7" stroke="#E59819" strokeWidth="1" strokeLinecap="round" opacity="0.55" />
      </svg>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>{props.rawText}</span>
    </span>
  );
}

// Human bubble: right-aligned neutral gray (#E9EAEB), optionally paired with the human's 28px avatar on the right.
export function UserRow(props: {
  text: string;
  anim: RowFrame;
  y: number;
  locale: Locale;
  avatarSrc?: string;
  avatarCrop?: AvatarCrop;
}): JSX.Element {
  const isThumbsUp = props.text.trim() === '👍';
  return (
    <div data-thread-row="" data-musechat-row="user" style={rowStyle(props.anim, props.y, 'right')}>
      <div
        data-musechat-bubble="user"
        style={{
          maxWidth: props.avatarSrc ? BUBBLE.maxWidthWithAvatar : BUBBLE.maxWidth,
          boxSizing: 'border-box',
          padding: `${BUBBLE.paddingY}px ${BUBBLE.paddingX}px`,
          borderRadius: BUBBLE.radius,
          background: COLORS.userBubble,
        }}
      >
        {isThumbsUp ? <VectorThumbsUp rawText={props.text} /> : <p style={bubbleText(props.locale)}>{props.text}</p>}
      </div>
      {props.avatarSrc ? (
        <MuseAvatar
          src={props.avatarSrc}
          size={AGENT_ROW.avatar}
          crop={props.avatarCrop}
          style={{ marginBottom: (TYPING_ROW_HEIGHT - AGENT_ROW.avatar) / 2 }}
        />
      ) : null}
    </div>
  );
}

function TypingBubbleDots(props: { elapsed: number; fps: number; color?: string }): JSX.Element {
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
              background: props.color ?? COLORS.textSecondary,
              opacity: dot.opacity,
              transform: `translateY(${dot.offsetY}px)`,
            }}
          />
        );
      })}
    </div>
  );
}

export interface AgentEyebrow {
  text: string;
  highlight?: string;
  avatarSrc?: string;
  avatarCrop?: AvatarCrop;
  initial?: string;
}

const EYEBROW_MONOGRAM_PALETTE: readonly { bg: string; text: string }[] = [
  { bg: '#dceee0', text: '#1f4a2a' },
  { bg: '#f6e1ec', text: '#75234d' },
  { bg: '#ffebc0', text: '#734d00' },
  { bg: '#dcebff', text: '#1e4b8f' },
  { bg: '#e8dcff', text: '#3f2278' },
];

function eyebrowMonogramColors(initial: string): { bg: string; text: string } {
  const code = initial.charCodeAt(0) || 0;
  return EYEBROW_MONOGRAM_PALETTE[code % EYEBROW_MONOGRAM_PALETTE.length]!;
}

function EyebrowMonogram(props: { initial: string }): JSX.Element {
  const colors = eyebrowMonogramColors(props.initial);
  const compact = props.initial.length > 1;
  return (
    <span
      data-musechat-eyebrow-initial=""
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: EYEBROW.avatar,
        height: EYEBROW.avatar,
        borderRadius: 9999,
        background: colors.bg,
        color: colors.text,
        fontSize: compact ? 8 : 9.5,
        lineHeight: `${EYEBROW.avatar}px`,
        fontWeight: 600,
        letterSpacing: compact ? '-0.03em' : undefined,
        flexShrink: 0,
      }}
    >
      {props.initial}
    </span>
  );
}

function EyebrowLabel(props: { eyebrow: AgentEyebrow; locale: Locale }): JSX.Element {
  const { text, highlight, avatarSrc, avatarCrop, initial } = props.eyebrow;
  const idx = highlight ? text.indexOf(highlight) : -1;
  return (
    <div
      data-musechat-eyebrow=""
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: EYEBROW.gap,
        padding: `0 ${EYEBROW.paddingX}px ${EYEBROW.paddingBottom}px ${EYEBROW.paddingX}px`,
        maxWidth: AGENT_ROW.maxWidth,
        boxSizing: 'border-box',
      }}
    >
      {avatarSrc ? (
        <MuseAvatar src={avatarSrc} size={EYEBROW.avatar} crop={avatarCrop} />
      ) : initial ? (
        <EyebrowMonogram initial={initial} />
      ) : null}
      <p
        style={{
          margin: 0,
          ...TYPE.eyebrow,
          color: COLORS.textSecondary,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          ...localeTextStyle(props.locale),
        }}
      >
        {idx >= 0 && highlight ? (
          <>
            {text.slice(0, idx)}
            <span style={{ fontWeight: 500 }}>{highlight}</span>
            {text.slice(idx + highlight.length)}
          </>
        ) : (
          text
        )}
      </p>
    </div>
  );
}

// Muse reply row: optional 28px avatar beside a bubble matching the Muse's scene conversation color,
// with optional product-accurate Figma 145:2314 eyebrow above the bubble showing the other human's avatar or initial & topic.
export function AgentRow(props: {
  text: string;
  anim: RowFrame;
  y: number;
  locale: Locale;
  fps: number;
  avatarSrc?: string;
  avatarCrop?: AvatarCrop;
  bubbleFill?: string;
  bubbleText?: string;
  eyebrow?: AgentEyebrow;
}): JSX.Element {
  const { anim } = props;
  return (
    <div data-thread-row="" data-musechat-row="agent" style={rowStyle(anim, props.y, 'left')}>
      {props.avatarSrc ? (
        <MuseAvatar
          src={props.avatarSrc}
          size={AGENT_ROW.avatar}
          crop={props.avatarCrop}
          style={{ marginBottom: (TYPING_ROW_HEIGHT - AGENT_ROW.avatar) / 2 }}
        />
      ) : null}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          minWidth: 0,
          maxWidth: AGENT_ROW.maxWidth,
        }}
      >
        {props.eyebrow ? <EyebrowLabel eyebrow={props.eyebrow} locale={props.locale} /> : null}
        <div
          data-musechat-bubble="agent"
          style={{
            maxWidth: AGENT_ROW.maxWidth,
            minWidth: 0,
            boxSizing: 'border-box',
            padding: `${AGENT_ROW.paddingY}px ${BUBBLE.paddingX}px`,
            borderRadius: BUBBLE.radius,
            background: props.bubbleFill ?? COLORS.agentBubble,
          }}
        >
          {anim.typing ? (
            <TypingBubbleDots elapsed={anim.typingElapsed} fps={props.fps} color={props.bubbleText} />
          ) : (
            <p style={bubbleText(props.locale, props.bubbleText)}>{props.text}</p>
          )}
        </div>
      </div>
    </div>
  );
}
