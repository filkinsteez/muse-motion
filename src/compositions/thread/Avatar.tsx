import type { CSSProperties, JSX } from 'react';
import { ReadyImage } from './ReadyImage';
import { StarBadge } from './StarBadge';
import { AVATAR, COLORS, TYPE, type AvatarFraming } from './tokens';

const INNER = AVATAR.size - 2 * AVATAR.border;

function firstGrapheme(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const first = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)[Symbol.iterator]().next();
    if (!first.done) return first.value.segment.toUpperCase();
  }
  return Array.from(trimmed)[0].toUpperCase();
}

function imageStyle(framing: AvatarFraming): CSSProperties {
  const crop = framing.crop;
  if (!crop) {
    return { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' };
  }
  return {
    position: 'absolute',
    left: `${crop.left}%`,
    top: `${crop.top}%`,
    width: `${crop.width}%`,
    height: `${crop.height}%`,
    maxWidth: 'none',
    display: 'block',
  };
}

// Figma uses a white circle for rows 2-3 and a rounded square for row 1; every row uses the circle here.
export function Avatar(props: {
  src?: string;
  framing: AvatarFraming;
  fallbackName: string;
  starSrc?: string;
}): JSX.Element {
  return (
    <div style={{ position: 'relative', width: AVATAR.size, height: AVATAR.size, flexShrink: 0 }}>
      <div
        data-thread-avatar=""
        style={{
          position: 'relative',
          width: AVATAR.size,
          height: AVATAR.size,
          boxSizing: 'border-box',
          borderRadius: AVATAR.radius,
          border: `${AVATAR.border}px solid ${COLORS.mediaStroke}`,
          background: COLORS.elevated,
          overflow: 'hidden',
        }}
      >
        {props.src ? (
          <div
            style={{
              position: 'absolute',
              left: (INNER - AVATAR.imageBox) / 2,
              top: props.framing.top,
              width: AVATAR.imageBox,
              height: AVATAR.imageBox,
              borderRadius: AVATAR.imageRadius,
              overflow: 'hidden',
            }}
          >
            <ReadyImage src={props.src} style={imageStyle(props.framing)} />
          </div>
        ) : (
          <div
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              ...TYPE.name,
              color: COLORS.textSecondary,
            }}
          >
            {firstGrapheme(props.fallbackName)}
          </div>
        )}
      </div>
      {props.starSrc ? <StarBadge iconSrc={props.starSrc} /> : null}
    </div>
  );
}
