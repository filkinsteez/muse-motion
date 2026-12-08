import type { JSX } from 'react';

// Generic UI glyphs on a 24-unit grid. Deliberately simple shapes: no platform logos or brand marks.

export type IconName =
  | 'heart'
  | 'commentRound'
  | 'commentDots'
  | 'commentLines'
  | 'send'
  | 'share'
  | 'bookmark'
  | 'moreH'
  | 'moreV'
  | 'thumbUp'
  | 'thumbDown'
  | 'remix'
  | 'music'
  | 'search'
  | 'home'
  | 'homeFilled'
  | 'playSquare'
  | 'friends'
  | 'inbox'
  | 'profile'
  | 'plus';

export type IconVariant = 'stroke' | 'fill';

const HEART =
  'M12 21s-7.5-4.6-9.6-9.2C.9 8.5 2.9 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3.2 1.7-2 3.1-3.2 5.3-3.2 3.8 0 5.8 4 4.3 7.3C19.5 16.4 12 21 12 21Z';
const COMMENT_ROUND = 'M7.2 19.4A9 9 0 1 0 4.6 16.8L3 21Z';
const COMMENT_DOTS =
  'M12 3.6c5.2 0 9.4 3.5 9.4 7.8s-4.2 7.8-9.4 7.8c-1 0-1.9-.1-2.8-.4L4.4 21l1.1-4C3.7 15.6 2.6 13.6 2.6 11.4c0-4.3 4.2-7.8 9.4-7.8Z';
const COMMENT_LINES =
  'M5 3.5h14A2.5 2.5 0 0 1 21.5 6v9a2.5 2.5 0 0 1-2.5 2.5H9.5L5 21.5v-4A2.5 2.5 0 0 1 2.5 15V6A2.5 2.5 0 0 1 5 3.5Z';
const SEND = 'M21.5 2.5 2.5 10l8 3.5 3.5 8Z';
const SHARE = 'M13.5 4.5 22 12l-8.5 7.5v-4.3c-5.4 0-8.9 1.7-11.5 5.3 1-5.6 4.2-10.6 11.5-11.6Z';
const BOOKMARK = 'M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.6L5 21V4.5A1.5 1.5 0 0 1 6.5 3Z';
const THUMB_UP =
  'M2.5 11.2A1.7 1.7 0 0 1 4.2 9.5H7V21H4.2a1.7 1.7 0 0 1-1.7-1.7ZM9 9.5l3.7-6.8c1.7.2 2.8 1.7 2.4 3.4L14.4 9.5h5.3a2 2 0 0 1 2 2.4l-1.4 7.4a2.1 2.1 0 0 1-2.1 1.7H9Z';
const HOME = 'M3.5 10.2 12 3.5l8.5 6.7V20a1 1 0 0 1-1 1h-4.8v-6.2H9.3V21H4.5a1 1 0 0 1-1-1Z';
const HOME_FILLED = 'M3.2 10.4 12 3.4l8.8 7v9.6a1.4 1.4 0 0 1-1.4 1.4h-4.7v-6.1H9.3v6.1H4.6a1.4 1.4 0 0 1-1.4-1.4Z';
const INBOX = 'M5 4.5h14A1.5 1.5 0 0 1 20.5 6v10a1.5 1.5 0 0 1-1.5 1.5h-8.2L6.5 21v-3.5H5A1.5 1.5 0 0 1 3.5 16V6A1.5 1.5 0 0 1 5 4.5Z';

function shape(name: IconName, variant: IconVariant, color: string, detail: string, strokeWidth: number): JSX.Element {
  const stroke = { fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const paint = variant === 'fill' ? { fill: color } : stroke;
  switch (name) {
    case 'heart':
      return <path d={HEART} {...paint} />;
    case 'commentRound':
      return <path d={COMMENT_ROUND} {...paint} />;
    case 'commentDots':
      return (
        <>
          <path d={COMMENT_DOTS} {...paint} />
          {[8, 12, 16].map((x) => (
            <circle key={x} cx={x} cy={11.4} r={1.35} fill={variant === 'fill' ? detail : color} />
          ))}
        </>
      );
    case 'commentLines':
      return (
        <>
          <path d={COMMENT_LINES} {...paint} />
          <path d="M7 8.5h10M7 12.5h6.5" fill="none" stroke={variant === 'fill' ? detail : color} strokeWidth={1.7} strokeLinecap="round" />
        </>
      );
    case 'send':
      return (
        <>
          <path d={SEND} {...paint} />
          <path d="M21.5 2.5 10.5 13.5" {...stroke} stroke={variant === 'fill' ? detail : color} />
        </>
      );
    case 'share':
      return <path d={SHARE} {...paint} />;
    case 'bookmark':
      return <path d={BOOKMARK} {...paint} />;
    case 'moreH':
      return (
        <>
          {[5, 12, 19].map((x) => (
            <circle key={x} cx={x} cy={12} r={1.9} fill={color} />
          ))}
        </>
      );
    case 'moreV':
      return (
        <>
          {[5, 12, 19].map((y) => (
            <circle key={y} cx={12} cy={y} r={1.9} fill={color} />
          ))}
        </>
      );
    case 'thumbUp':
      return <path d={THUMB_UP} {...paint} />;
    case 'thumbDown':
      return <path d={THUMB_UP} transform="translate(0 24) scale(1 -1)" {...paint} />;
    case 'remix':
      return (
        <path
          d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3M4.5 12a7.5 7.5 0 0 1 12.8-5.3M17.5 3v3.8h-3.8M6.5 21v-3.8h3.8"
          {...stroke}
          strokeWidth={variant === 'fill' ? strokeWidth * 1.3 : strokeWidth}
        />
      );
    case 'music':
      return (
        <>
          <path d="M9 17.5V5.2l11-2.2v12" {...stroke} />
          <circle cx={6.5} cy={17.5} r={2.6} fill={color} />
          <circle cx={17.5} cy={15} r={2.6} fill={color} />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx={10.8} cy={10.8} r={6.8} {...stroke} />
          <path d="M15.8 15.8 21 21" {...stroke} />
        </>
      );
    case 'home':
      return <path d={HOME} {...stroke} />;
    case 'homeFilled':
      return <path d={HOME_FILLED} fill={color} />;
    case 'playSquare':
      return (
        <>
          <rect x={3} y={3} width={18} height={18} rx={5} {...stroke} />
          <path d="M10 8.6v6.8l5.6-3.4Z" fill={color} />
        </>
      );
    case 'friends':
      return (
        <>
          <circle cx={9} cy={8.2} r={3.5} {...stroke} />
          <path d="M2.8 19.6c.5-3.5 3-5.6 6.2-5.6s5.7 2.1 6.2 5.6" {...stroke} />
          <circle cx={16.9} cy={9} r={2.7} {...stroke} />
          <path d="M16.4 14.2c2.6-.1 4.4 1.7 4.9 4.6" {...stroke} />
        </>
      );
    case 'inbox':
      return <path d={INBOX} {...stroke} />;
    case 'profile':
      return (
        <>
          <circle cx={12} cy={8.2} r={3.9} {...stroke} />
          <path d="M4.6 20.5c.8-4 3.7-6.4 7.4-6.4s6.6 2.4 7.4 6.4" {...stroke} />
        </>
      );
    case 'plus':
      return <path d="M12 6.5v11M6.5 12h11" {...stroke} strokeWidth={3} />;
    default: {
      const unreachable: never = name;
      throw new Error(`Unknown icon: ${String(unreachable)}`);
    }
  }
}

/**
 * A glyph centered on (cx, cy), `size` canvas px square. `strokeWidth` is in grid units (24 = icon size);
 * `detail` colors cut-outs inside filled glyphs. `part` names it for dev/capture.ts's overlap check; null for
 * glyphs that sit inside another part on purpose.
 */
export function Icon(props: {
  name: IconName;
  cx: number;
  cy: number;
  size: number;
  variant?: IconVariant;
  color?: string;
  detail?: string;
  strokeWidth?: number;
  part?: string | null;
}) {
  const { name, cx, cy, size, variant = 'stroke', color = '#ffffff', detail = 'rgba(0,0,0,0.38)', strokeWidth = 2, part = `icon:${name}` } = props;
  return (
    <g transform={`translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})`} data-icon={name} data-part={part ?? undefined}>
      {shape(name, variant, color, detail, strokeWidth)}
    </g>
  );
}
