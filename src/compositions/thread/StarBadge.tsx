import type { JSX } from 'react';
import { ReadyImage } from './ReadyImage';
import { COLORS, STAR_BADGE } from './tokens';

export function StarBadge(props: { iconSrc: string }): JSX.Element {
  return (
    <div
      data-thread-star-badge=""
      style={{
        position: 'absolute',
        left: STAR_BADGE.offset,
        top: STAR_BADGE.offset,
        width: STAR_BADGE.size,
        height: STAR_BADGE.size,
        borderRadius: STAR_BADGE.radius,
        background: COLORS.elevated,
        overflow: 'hidden',
      }}
    >
      <ReadyImage
        src={props.iconSrc}
        style={{
          position: 'absolute',
          left: STAR_BADGE.iconInset,
          top: STAR_BADGE.iconInset,
          width: STAR_BADGE.iconSize,
          height: STAR_BADGE.iconSize,
          display: 'block',
        }}
      />
    </div>
  );
}
