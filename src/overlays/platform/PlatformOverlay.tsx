import { useId, type CSSProperties, type JSX } from 'react';
import type { Rect } from '../../engine/schema';
import { Icon, type IconName } from './icons';
import { PLATFORM_LAYOUTS, REELS_NAV_HEIGHT, avatarBadge, countY, type ColumnItem, type InfoLayout, type PlatformLayout } from './layouts';
import { fitText } from './textFit';
import {
  PLATFORM_CANVAS,
  PLATFORM_LABELS,
  PLATFORM_SHORT_LABELS,
  bottomLift,
  platformSafeZone,
  platformUi,
  safeZoneRect,
  type PlatformId,
  type PlatformUiRegionId,
} from './platforms';

export type PlatformOverlayTheme = 'app' | 'contrast';

export interface PlatformOverlayProps {
  platform: PlatformId;
  /** Whole-overlay opacity, 0–1. */
  opacity?: number;
  /** Outline the platform's safe zone (PLATFORM_SAFE_ZONES, adjusted for bottomNav). */
  showSafeZone?: boolean;
  /** 'app': white UI with soft shadows and scrims, as the apps draw over video. 'contrast': heavier shadows and scrims, for light frames. */
  theme?: PlatformOverlayTheme;
  /** Reels only: Instagram's tab bar over the bottom of the video, as on 9:16 screens. TikTok always draws its tab bar. */
  bottomNav?: boolean;
  /** Playback position shown by the progress bar, 0–1. */
  progress?: number;
  /** Badge across the top: true for the review label, or custom text. */
  label?: boolean | string;
  /** Debug: outline the bounding box of each UI group. */
  showRegions?: boolean;
  className?: string;
  style?: CSSProperties;
}

const { width: W, height: H } = PLATFORM_CANVAS;
const FONT = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
/** The overlay sits outside the composition root, inside the editor's scoped CSS; inherited text and paint stop here. */
const ROOT_STYLE: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: '100%',
  height: '100%',
  display: 'block',
  overflow: 'hidden',
  pointerEvents: 'none',
  color: '#fff',
  direction: 'ltr',
  writingMode: 'horizontal-tb',
  fontStyle: 'normal',
  fontWeight: 400,
  fontVariant: 'normal',
  fontFeatureSettings: 'normal',
  fontVariationSettings: 'normal',
  letterSpacing: 'normal',
  wordSpacing: 'normal',
  textTransform: 'none',
  textShadow: 'none',
  textRendering: 'auto',
  WebkitFontSmoothing: 'auto',
  fill: '#fff',
  stroke: 'none',
  strokeWidth: 1,
};
const WHITE = '#ffffff';
const DIM = 'rgba(255,255,255,0.72)';
const MUTED = 'rgba(255,255,255,0.62)';
const MORE = '… more';
const REGION_COLORS: Record<PlatformUiRegionId, string> = {
  topBar: '#4fd8e6',
  actionColumn: '#ff5fa2',
  bottomInfo: '#7aa2ff',
  progressBar: '#9be15d',
  bottomNav: '#ffb547',
};

interface Paint {
  art: string;
  disc: string;
  /** Extra shadow for small labels that sit over bare video (counts, tabs). */
  label: string;
}

function TopBar({ platform, layout, paint }: { platform: PlatformId; layout: PlatformLayout; paint: Paint }): JSX.Element {
  const bar = layout.topBar;
  const cy = bar.y + bar.height / 2;
  switch (platform) {
    case 'reels':
      // In a real scrolling Reels session, the "Reels ∨" + camera header only appears on the first video and does not persist.
      return <g data-region="topBar" />;
    case 'tiktok':
      return (
        <g data-region="topBar">
          <text
            data-part="tab:following"
            x={432}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={41}
            fontWeight={500}
            fill={DIM}
            filter={paint.label}
          >
            Following
          </text>
          <text
            data-part="tab:forYou"
            x={666}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={41}
            fontWeight={700}
            fill={WHITE}
            filter={paint.label}
          >
            For You
          </text>
          <rect data-part="tab:underline" x={640} y={bar.y + bar.height - 10} width={52} height={5} rx={2.5} fill={WHITE} />
          <Icon name="search" cx={1012} cy={cy - 4} size={54} strokeWidth={1.9} />
        </g>
      );
    case 'shorts':
      return (
        <g data-region="topBar">
          <Icon name="search" cx={900} cy={cy} size={62} />
          <Icon name="moreV" cx={1012} cy={cy} size={62} />
        </g>
      );
    default: {
      const unreachable: never = platform;
      throw new Error(`Unknown platform: ${String(unreachable)}`);
    }
  }
}

function ColumnEntry({ item, layout, paint }: { item: ColumnItem; layout: PlatformLayout; paint: Paint }): JSX.Element {
  const { column } = layout;
  const { cx, countSize, iconStyle, iconStroke } = column;
  const r = item.size / 2;
  switch (item.kind) {
    case 'icon':
      return (
        <g>
          <Icon name={item.icon} cx={cx} cy={item.cy} size={item.size} variant={iconStyle} strokeWidth={iconStroke} />
          {item.count ? (
            <text
              data-part={`count:${item.icon}`}
              x={cx}
              y={countY(item, column)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={countSize}
              fontWeight={600}
              fill={WHITE}
              filter={paint.label}
            >
              {item.count}
            </text>
          ) : null}
        </g>
      );
    case 'avatar': {
      const badge = avatarBadge(item.size);
      return (
        <g data-part="avatar">
          <circle cx={cx} cy={item.cy} r={r - 1.5} fill={paint.art} stroke={WHITE} strokeWidth={3} />
          <circle cx={cx} cy={item.cy + r} r={badge / 2} fill="#ff3b5c" />
          <Icon name="plus" cx={cx} cy={item.cy + r} size={badge * 0.62} part={null} />
        </g>
      );
    }
    case 'audioDisc':
      return (
        <g data-part="audioDisc">
          <circle cx={cx} cy={item.cy} r={r} fill={paint.disc} />
          <circle cx={cx} cy={item.cy} r={r * 0.8} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={1.5} />
          <circle cx={cx} cy={item.cy} r={r * 0.56} fill={paint.art} />
          <circle cx={cx} cy={item.cy} r={r * 0.1} fill="#141415" />
        </g>
      );
    case 'audioThumb':
      return (
        <rect
          data-part="audioThumb"
          x={cx - r}
          y={item.cy - r}
          width={item.size}
          height={item.size}
          rx={item.size * 0.22}
          fill={paint.art}
          stroke={WHITE}
          strokeWidth={3}
        />
      );
    default: {
      const unreachable: never = item;
      throw new Error(`Unknown column item: ${JSON.stringify(unreachable)}`);
    }
  }
}

function BottomInfo({ info, paint }: { info: InfoLayout; paint: Paint }): JSX.Element {
  const { box, pill } = info;
  const handleX = info.avatar ? box.x + info.avatar + 18 : box.x;
  const solid = pill?.style === 'solid';
  const line1 = fitText(info.caption[0], info.maxWidth, info.captionSize, { suffix: '…' });
  const line2 = fitText(info.caption[1], info.maxWidth, info.captionSize, { suffix: MORE, suffixWeight: 600 });
  const audioX = box.x + info.audioSize + 14;
  const audioWidth = box.x + info.maxWidth - audioX;
  const audio = fitText(info.audio, audioWidth, info.audioSize, { weight: 500, suffix: '…' });
  return (
    <g data-region="bottomInfo">
      {info.avatar ? (
        <circle data-part="profile" cx={box.x + info.avatar / 2} cy={info.usernameY} r={info.avatar / 2 - 1.5} fill={paint.art} stroke={WHITE} strokeWidth={3} />
      ) : null}
      <text data-part="handle" x={handleX} y={info.usernameY} fontSize={info.handleSize} fontWeight={700} dominantBaseline="central" fill={WHITE}>
        {info.handle}
      </text>
      {pill ? (
        <g data-part="pill">
          <rect
            x={pill.x}
            y={info.usernameY - pill.height / 2}
            width={pill.width}
            height={pill.height}
            rx={solid ? pill.height / 2 : 14}
            fill={solid ? WHITE : 'none'}
            stroke={solid ? 'none' : 'rgba(255,255,255,0.9)'}
            strokeWidth={2.5}
          />
          <text
            x={pill.x + pill.width / 2}
            y={info.usernameY}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={Math.round(pill.height * 0.54)}
            fontWeight={600}
            fill={solid ? '#0f0f0f' : WHITE}
          >
            {pill.label}
          </text>
        </g>
      ) : null}
      <text data-part="caption:1" data-max-width={info.maxWidth} x={box.x} y={info.captionY[0]} fontSize={info.captionSize} dominantBaseline="central" fill={WHITE}>
        {line1.truncated ? `${line1.text}…` : line1.text}
      </text>
      <text data-part="caption:2" data-max-width={info.maxWidth} x={box.x} y={info.captionY[1]} fontSize={info.captionSize} dominantBaseline="central" fill={WHITE}>
        {line2.text}
        <tspan fill={DIM} fontWeight={600}>
          {MORE}
        </tspan>
      </text>
      <Icon name="music" cx={box.x + info.audioSize / 2} cy={info.audioY} size={info.audioSize} />
      <text data-part="audio" data-max-width={audioWidth} x={audioX} y={info.audioY} fontSize={info.audioSize} fontWeight={500} dominantBaseline="central" fill={WHITE}>
        {audio.truncated ? `${audio.text}…` : audio.text}
      </text>
    </g>
  );
}

const TIKTOK_NAV: { icon: IconName | null; label: string }[] = [
  { icon: 'homeFilled', label: 'Home' },
  { icon: 'friends', label: 'Friends' },
  { icon: null, label: 'Create' },
  { icon: 'inbox', label: 'Inbox' },
  { icon: 'profile', label: 'Profile' },
];

/** TikTok's solid tab bar: Home (active), Friends, the create pill, Inbox, Profile. */
function TikTokNav({ nav }: { nav: Rect }): JSX.Element {
  const slot = nav.width / TIKTOK_NAV.length;
  const iconY = nav.y + 44;
  const labelY = nav.y + 94;
  const pillY = nav.y + 54;
  return (
    <g data-region="bottomNav">
      <rect x={nav.x} y={nav.y} width={nav.width} height={nav.height} fill="#000000" />
      <rect x={nav.x} y={nav.y} width={nav.width} height={1.5} fill="rgba(255,255,255,0.08)" />
      {TIKTOK_NAV.map((item, i) => {
        const cx = nav.x + slot * (i + 0.5);
        if (!item.icon) {
          return (
            <g key={item.label} data-part="nav:create">
              <rect x={cx - 46} y={pillY - 30} width={92} height={60} rx={16} fill={WHITE} />
              <Icon name="plus" cx={cx} cy={pillY} size={50} color="#000000" part={null} />
            </g>
          );
        }
        const active = i === 0;
        const color = active ? WHITE : MUTED;
        return (
          <g key={item.label}>
            <Icon name={item.icon} cx={cx} cy={iconY} size={56} color={color} strokeWidth={1.9} part={`nav:${item.label}`} />
            <text
              data-part={`navLabel:${item.label}`}
              x={cx}
              y={labelY}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={24}
              fontWeight={active ? 600 : 500}
              fill={color}
            >
              {item.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const NAV_ICONS: IconName[] = ['home', 'playSquare', 'send', 'search'];

function ReelsNav({ paint }: { paint: Paint }): JSX.Element {
  const top = H - REELS_NAV_HEIGHT;
  const cy = top + REELS_NAV_HEIGHT / 2;
  const slot = W / (NAV_ICONS.length + 1);
  return (
    <g data-region="bottomNav">
      <rect x={0} y={top} width={W} height={REELS_NAV_HEIGHT} fill="#000000" />
      <rect x={0} y={top} width={W} height={2} fill="rgba(255,255,255,0.12)" />
      {NAV_ICONS.map((name, i) => (
        <Icon key={name} name={name} cx={slot * (i + 0.5)} cy={cy} size={66} />
      ))}
      <circle cx={slot * (NAV_ICONS.length + 0.5)} cy={cy} r={31} fill={paint.art} stroke={WHITE} strokeWidth={3} />
    </g>
  );
}

function outlinedText(x: number, y: number, text: string, color: string, size = 26): JSX.Element {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={700} fill={color} stroke="rgba(0,0,0,0.7)" strokeWidth={5} paintOrder="stroke" strokeLinejoin="round">
      {text}
    </text>
  );
}

/**
 * Editor/review-only mock of a platform's video player chrome on the 1080x1920 canvas, drawn with generic vector
 * shapes and placeholder text. Fills its positioned parent; never part of a deliverable.
 */
export function PlatformOverlay(props: PlatformOverlayProps): JSX.Element {
  const { platform, opacity = 1, showSafeZone = false, theme = 'app', bottomNav = false, progress = 0.3, label = false, showRegions = false } = props;
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '');
  const ids = {
    shadow: `pov-shadow-${uid}`,
    label: `pov-label-${uid}`,
    top: `pov-top-${uid}`,
    bottom: `pov-bottom-${uid}`,
    art: `pov-art-${uid}`,
    disc: `pov-disc-${uid}`,
  };
  const paint: Paint = { art: `url(#${ids.art})`, disc: `url(#${ids.disc})`, label: `url(#${ids.label})` };
  const layout = PLATFORM_LAYOUTS[platform];
  const opts = { bottomNav };
  const lift = bottomLift(platform, opts);
  const contrast = theme === 'contrast';
  const boost = contrast ? 1.5 : 1;
  const { scrims } = layout;
  const topAlpha = Math.min(0.85, scrims.topAlpha * boost);
  const bottomAlpha = Math.min(0.85, scrims.bottomAlpha * boost);
  const bottomFrom = scrims.bottomFrom - lift;
  // The bottom scrim ends where an opaque tab bar starts.
  const scrimEnd = layout.nav ? layout.nav.y : H - lift;
  const progressValue = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const zone = platformSafeZone(platform, opts);
  const safe = safeZoneRect(zone);
  const badge = label === true ? `REVIEW ONLY · ${PLATFORM_SHORT_LABELS[platform]} UI mock-up` : label || '';
  const badgeWidth = Math.round(badge.length * 15.5 + 56);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`${PLATFORM_LABELS[platform]} player UI (approximate mock-up)`}
      data-testid="platform-overlay"
      data-platform={platform}
      className={props.className}
      fontFamily={FONT}
      style={{ ...ROOT_STYLE, opacity, ...props.style }}
    >
      <defs>
        {/* Eased ramps keep the scrims near the edges, so light video stays clean above the UI. */}
        <linearGradient id={ids.top} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity={topAlpha} />
          <stop offset="0.55" stopColor="#000" stopOpacity={topAlpha * 0.3} />
          <stop offset="1" stopColor="#000" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={ids.bottom} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity={0} />
          <stop offset="0.3" stopColor="#000" stopOpacity={bottomAlpha * 0.45} />
          <stop offset="0.55" stopColor="#000" stopOpacity={bottomAlpha * 0.85} />
          <stop offset="1" stopColor="#000" stopOpacity={bottomAlpha} />
        </linearGradient>
        <linearGradient id={ids.art} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8d9bb0" />
          <stop offset="1" stopColor="#d7c4ae" />
        </linearGradient>
        <radialGradient id={ids.disc} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.55" stopColor="#2c2c2f" />
          <stop offset="1" stopColor="#0b0b0c" />
        </radialGradient>
        {/* A tight shadow for edges plus a faint halo: white UI stays legible over white video. */}
        <filter id={ids.shadow} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feDropShadow dx={0} dy={1} stdDeviation={1.2} floodColor="#000" floodOpacity={contrast ? 0.85 : 0.58} />
          <feDropShadow dx={0} dy={0} stdDeviation={contrast ? 8 : 4} floodColor="#000" floodOpacity={contrast ? 0.4 : 0.24} />
        </filter>
        <filter id={ids.label} x="-10%" y="-25%" width="120%" height="150%" colorInterpolationFilters="sRGB">
          <feDropShadow dx={0} dy={1} stdDeviation={1} floodColor="#000" floodOpacity={0.45} />
        </filter>
      </defs>

      {topAlpha > 0 ? <rect x={0} y={0} width={W} height={scrims.topHeight} fill={`url(#${ids.top})`} /> : null}
      <rect x={0} y={bottomFrom} width={W} height={scrimEnd - bottomFrom} fill={`url(#${ids.bottom})`} />

      <g filter={`url(#${ids.shadow})`}>
        <TopBar platform={platform} layout={layout} paint={paint} />
        <g transform={lift ? `translate(0 ${-lift})` : undefined}>
          <g data-region="actionColumn">
            {layout.column.items.map((item, i) => (
              <ColumnEntry key={i} item={item} layout={layout} paint={paint} />
            ))}
          </g>
          <BottomInfo info={layout.info} paint={paint} />
          <g data-region="progressBar">
            <rect x={0} y={layout.progress.y} width={W} height={layout.progress.height} fill={layout.progress.track} />
            <rect x={0} y={layout.progress.y} width={W * progressValue} height={layout.progress.height} fill={layout.progress.fill} />
          </g>
        </g>
      </g>
      {layout.nav ? <TikTokNav nav={layout.nav} /> : null}
      {lift ? <ReelsNav paint={paint} /> : null}

      {showRegions
        ? (Object.entries(platformUi(platform, opts)) as [PlatformUiRegionId, Rect][]).map(
            ([region, box]) => (
              <g key={region} data-testid={`platform-region-${region}`}>
                <rect {...box} fill={`${REGION_COLORS[region]}22`} stroke={REGION_COLORS[region]} strokeWidth={3} />
                {outlinedText(box.x + 8, box.y + 30, region, REGION_COLORS[region], 24)}
              </g>
            ),
          )
        : null}

      {showSafeZone ? (
        <g data-testid="platform-safe-zone" data-insets={`${zone.top},${zone.right},${zone.bottom},${zone.left}`}>
          <rect {...safe} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={4} />
          <rect {...safe} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth={2} strokeDasharray="16 12" />
        </g>
      ) : null}

      {badge ? (
        <g data-testid="platform-review-label" data-part="badge">
          <rect x={(W - badgeWidth) / 2} y={22} width={badgeWidth} height={46} rx={23} fill="rgba(0,0,0,0.62)" />
          <text x={W / 2} y={45} textAnchor="middle" dominantBaseline="central" fontSize={26} fontWeight={700} letterSpacing={1} fill={WHITE}>
            {badge}
          </text>
        </g>
      ) : null}
    </svg>
  );
}
