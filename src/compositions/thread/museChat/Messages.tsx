import type { CSSProperties, JSX } from 'react';
import type { Locale } from '../../../engine/schema';
import { localeTextStyle } from '../../../styles/text';
import { typingDot } from '../animation';
import { ReadyImage } from '../ReadyImage';
import { MuseAvatar } from './Chrome';
import type { RowFrame } from './timeline';
import {
  AGENT_ROW,
  type AvatarCrop,
  BUBBLE,
  BUBBLE_FONT_FEATURES,
  COLORS,
  EYEBROW,
  EYEBROW_LINE_HEIGHT,
  LINE_HEIGHT,
  MUSE_CHAT_ASSETS,
  SCREEN,
  SLOT,
  TYPE,
  TYPING_BUBBLE,
} from './tokens';

// One-line agent bubble height; the typing bubble matches it so the reveal does not jump.
export const TYPING_ROW_HEIGHT = LINE_HEIGHT + AGENT_ROW.paddingY * 2;
// Eyebrow height above an agent bubble (single-line 18px label + 4px bottom gap = 22px).
export const EYEBROW_ROW_HEIGHT = Math.max(EYEBROW.avatar, EYEBROW_LINE_HEIGHT) + EYEBROW.paddingBottom;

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

// Authentic 160x160 Apple Color Emoji 👍 rendered as a GPU-filtered image instead of an inline 17px
// bitmap font strike, keeping genuine iOS artwork with smooth sub-pixel scaling inside Phone3D.
function IosThumbsUp(props: { rawText: string; src: string }): JSX.Element {
  return (
    <span
      data-musechat-ios-emoji="thumbs-up"
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: LINE_HEIGHT,
      }}
    >
      <ReadyImage src={props.src} style={{ width: 21, height: 21, display: 'block', objectFit: 'contain' }} />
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
  assetUrl: (path: string) => string;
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
        {isThumbsUp ? (
          <IosThumbsUp rawText={props.text} src={props.assetUrl(MUSE_CHAT_ASSETS.thumbsUpIos)} />
        ) : (
          <p style={bubbleText(props.locale)}>{props.text}</p>
        )}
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
