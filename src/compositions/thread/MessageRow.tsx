import type { JSX } from 'react';
import type { Locale } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { localeTextStyle } from '../../styles/text';
import type { RowAnimation } from './animation';
import { Avatar } from './Avatar';
import { MessageBody } from './MessageBody';
import { TypingDots } from './TypingDots';
import { COLORS, FOOTNOTE_BASELINE_SHIFT, ROW, TYPE, type AvatarFraming } from './tokens';

export function metaText(ownerLabel: string, timestamp?: string): string {
  return [ownerLabel, timestamp].filter((part) => part && part.trim()).join(' · ');
}

export function MessageRow(props: {
  line: ResolvedLine;
  anim: RowAnimation;
  avatarSrc?: string;
  avatarFraming: AvatarFraming;
  starSrc: string;
  isOwn?: boolean;
  fps: number;
  locale: Locale;
}): JSX.Element {
  const { line, anim } = props;
  const speaker = line.speaker;
  const isOwn = props.isOwn ?? Boolean(speaker.isOwnMuse);
  const textStyle = localeTextStyle(props.locale);
  return (
    <div
      data-thread-row={line.id}
      data-own-muse={isOwn ? 'true' : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        gap: ROW.gap,
        alignItems: 'flex-start',
        paddingRight: ROW.paddingRight,
        width: '100%',
        boxSizing: 'border-box',
        flexShrink: 0,
        visibility: anim.visible ? 'visible' : 'hidden',
        opacity: anim.opacity < 1 ? anim.opacity : undefined,
        transform: anim.shiftY ? `translateY(${anim.shiftY}px)` : undefined,
      }}
    >
      <Avatar
        src={props.avatarSrc}
        framing={props.avatarFraming}
        fallbackName={speaker.displayName}
        starSrc={isOwn ? props.starSrc : undefined}
      />
      <div
        style={{
          flex: '1 0 0',
          minWidth: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          wordBreak: 'break-word',
        }}
      >
        <div style={{ display: 'flex', gap: ROW.headerGap, alignItems: 'center', width: '100%' }}>
          <p
            style={{
              margin: 0,
              ...TYPE.name,
              color: COLORS.textPrimary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              // Figma rounds auto-width text boxes up to whole px, which sets where the meta starts.
              width: 'calc-size(max-content, round(up, size, 1px))',
              minWidth: 0,
              ...textStyle,
            }}
          >
            {speaker.displayName}
          </p>
          <p
            style={{
              position: 'relative',
              top: FOOTNOTE_BASELINE_SHIFT,
              margin: 0,
              flex: '1 0 0',
              minWidth: 1,
              ...TYPE.meta,
              color: COLORS.textSecondary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              ...textStyle,
            }}
          >
            {metaText(speaker.ownerLabel, line.timestamp)}
          </p>
        </div>
        <div style={{ position: 'relative', width: '100%' }}>
          <MessageBody
            text={line.text}
            locale={props.locale}
            style={{
              opacity: anim.bodyOpacity < 1 ? anim.bodyOpacity : undefined,
              transform: anim.bodyShiftY ? `translateY(${anim.bodyShiftY}px)` : undefined,
              visibility: anim.typing ? 'hidden' : undefined,
            }}
          />
          {anim.typing ? <TypingDots elapsedFrames={anim.typingElapsed} fps={props.fps} /> : null}
        </div>
      </div>
    </div>
  );
}
