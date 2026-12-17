import type { CSSProperties, JSX, ReactNode } from 'react';
import { EASINGS } from '../../../engine/easing';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { getAsset } from '../../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import { Text, footnoteShift, type AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import { FH_ASSETS, MUSE_PAIR } from '../familyHub/tokens';
import { CHECKS, DrawnCheck, springPop } from '../motion';
import { SpaceNavBar } from '../SpaceNavBar';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { projectDashboardCopy } from './copy';
import {
  PROJECT_DASHBOARD_STATE_PROGRESS,
  projectDashboardProgress,
  phase,
  type ProjectDashboardProgress,
  type ProjectDashboardState,
} from './timeline';
import { CHIP, CONTENT, DASH_SCREEN, DC, DT, HERO_HEIGHT, HOME_INDICATOR, PERSON, SYMBOL_FONT } from './tokens';

export interface ProjectDashboardSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  state?: ProjectDashboardState;
  placeholderReason?: string;
}

type TextStyle = CSSProperties;
const easeOut = EASINGS.easeOutCubic;

const ring = (width: number, color: string = DC.white): CSSProperties => ({
  boxShadow: `0 0 0 ${width}px ${color}`,
});

function withSymbols(label: string): ReactNode {
  const parts = label.split(/([✓✔])/);
  if (parts.length === 1) return label;
  return parts.map((part, i) => (i % 2 === 1 ? <span key={i} style={{ fontFamily: SYMBOL_FONT }}>{part}</span> : part));
}

function Pill(props: {
  label: string;
  bg: string;
  color: string;
  border?: string;
  text?: CSSProperties;
  textStyle: TextStyle;
  style?: CSSProperties;
  icon?: ReactNode;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        padding: `${CHIP.paddingY}px ${CHIP.paddingX}px`,
        borderRadius: CHIP.radius,
        background: props.bg,
        border: props.border ? `1px solid ${props.border}` : undefined,
        flexShrink: 0,
        ...props.style,
      }}
    >
      {props.icon}
      <p style={{ margin: 0, whiteSpace: 'nowrap', ...(props.text ?? DT.badge), color: props.color, ...props.textStyle }}>
        {withSymbols(props.label)}
      </p>
    </div>
  );
}

function InitialBadge(props: {
  initial: string;
  colors: { bg: string; text: string };
  textStyle: TextStyle;
  ringColor?: string;
  size?: number;
  style?: CSSProperties;
}): JSX.Element {
  const size = props.size ?? PERSON.size;
  return (
    <div
      data-dash-badge="initial"
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 9999,
        background: props.colors.bg,
        ...ring(PERSON.border, props.ringColor ?? DC.white),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <Text style={{ ...DT.initial24, color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
        {props.initial}
      </Text>
    </div>
  );
}

function MusePairBadges(props: { leftSrc: string; rightSrc: string; ringColor?: string }): JSX.Element {
  const s = MUSE_PAIR.size;
  const circle: CSSProperties = { position: 'relative', width: s, height: s, borderRadius: 9999, overflow: 'hidden', flexShrink: 0 };
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
      <div style={{ ...circle, marginRight: MUSE_PAIR.overlap }}>
        <ReadyImage src={props.leftSrc} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </div>
      <div style={{ ...circle, ...ring(MUSE_PAIR.border, props.ringColor ?? DC.white) }}>
        <ReadyImage src={props.rightSrc} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </div>
    </div>
  );
}

function Checkbox(props: { t: number }): JSX.Element {
  const on = phase(props.t, 0, 0.5, easeOut);
  const draw = phase(props.t, 0.2, 0.78);
  return (
    <div style={{ position: 'relative', width: 26, height: 26, flexShrink: 0 }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 26,
          background: DC.checkboxEmpty,
          border: '1.5px solid rgba(15, 23, 42, 0.1)',
          boxSizing: 'border-box',
        }}
      />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 26,
            background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
            boxShadow: '0 4px 10px rgba(16, 185, 129, 0.34)',
            overflow: 'hidden',
            opacity: on,
            transform: on < 1 ? `scale(${lerp(0.7, 1, springPop(on))})` : undefined,
          }}
        >
          <DrawnCheck icon={CHECKS.checkbox} size={15} t={draw} style={{ position: 'absolute', left: 5.5, top: 5.5 }} />
        </div>
      ) : null}
    </div>
  );
}

function GlowingReadinessRing(props: { pct: number; textStyle: TextStyle }): JSX.Element {
  const size = 152;
  const stroke = 13.5;
  const radius = (size - stroke - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - props.pct / 100);
  const displayPct = `${Math.round(props.pct)}%`;

  return (
    <div
      data-dash="ring"
      style={{
        position: 'relative',
        width: size,
        height: size,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ transform: 'rotate(-90deg)', display: 'block' }}
      >
        <defs>
          <linearGradient id="dash-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="52%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#60a5fa" />
          </linearGradient>
        </defs>
        {/* Subtle inner radial glow disc */}
        <circle cx={size / 2} cy={size / 2} r={radius - 10} fill="rgba(34, 211, 238, 0.06)" />
        {/* Track */}
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={DC.ringTrack} strokeWidth={stroke} />
        {/* Soft outer bloom stroke */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#dash-ring-grad)"
          strokeWidth={stroke + 7}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          opacity={0.22}
        />
        {/* Crisp primary progress arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#dash-ring-grad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <Text
        style={{
          ...DT.ringValue,
          position: 'absolute',
          color: DC.white,
          textAlign: 'center',
        }}
        textStyle={props.textStyle}
      >
        {displayPct}
      </Text>
    </div>
  );
}

const VELOCITY_BASE = [0.36, 0.48, 0.44, 0.62, 0.7, 0.78, 0.74] as const;
const VELOCITY_PEAK = [0.4, 0.52, 0.5, 0.68, 0.78, 0.88, 0.98] as const;

function VelocityChart(props: { boost: number; deltaLabel: string; textStyle: TextStyle }): JSX.Element {
  const heights = VELOCITY_BASE.map((base, idx) => lerp(base, VELOCITY_PEAK[idx], props.boost));
  const chartW = 162;
  const chartH = 112;
  const barW = 14;
  const gap = (chartW - barW * heights.length) / (heights.length - 1);

  const sparkPoints = heights.map((h, i) => ({
    x: i * (barW + gap) + barW / 2,
    y: chartH - h * 78 - 18,
  }));

  const sparkPath = sparkPoints.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    const prev = sparkPoints[i - 1];
    const cx = ((prev.x + pt.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
  }, '');

  const last = sparkPoints[sparkPoints.length - 1];
  const areaPath = `${sparkPath} L ${last.x.toFixed(1)} ${chartH} L ${sparkPoints[0].x.toFixed(1)} ${chartH} Z`;

  return (
    <div
      data-dash="velocity-chart"
      style={{
        flex: '1 1 0',
        minWidth: 0,
        height: 152,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <svg
        aria-hidden="true"
        width={chartW}
        height={chartH}
        viewBox={`0 0 ${chartW} ${chartH}`}
        style={{ display: 'block', overflow: 'visible', width: '100%', height: chartH }}
      >
        <defs>
          <linearGradient id="dash-bar-cool" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#312e81" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="dash-bar-hot" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity="1" />
            <stop offset="100%" stopColor="#0891b2" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="dash-spark-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="dash-spark-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#818cf8" />
            <stop offset="55%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>

        {/* Subtle horizontal chart guides */}
        <line x1="0" y1="22" x2={chartW} y2="22" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
        <line x1="0" y1="56" x2={chartW} y2="56" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
        <line x1="0" y1="90" x2={chartW} y2="90" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />

        {/* Sparkline subtle glow fill */}
        <path d={areaPath} fill="url(#dash-spark-area)" />

        {/* 7 animated velocity bars */}
        {heights.map((h, i) => {
          const bh = Math.max(12, h * 72);
          const x = i * (barW + gap);
          const y = chartH - bh;
          const hot = i >= 5;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={barW}
              height={bh}
              rx={5}
              fill={hot ? 'url(#dash-bar-hot)' : 'url(#dash-bar-cool)'}
            />
          );
        })}

        {/* Glowing upward sparkline */}
        <path d={sparkPath} fill="none" stroke="#22d3ee" strokeWidth="6" strokeLinecap="round" opacity="0.24" />
        <path d={sparkPath} fill="none" stroke="url(#dash-spark-line)" strokeWidth="2.6" strokeLinecap="round" />

        {/* Live peak pulse node */}
        <circle cx={last.x} cy={last.y} r={7.5} fill="#34d399" opacity="0.28" />
        <circle cx={last.x} cy={last.y} r={4} fill="#6ee7b7" stroke="#0b1020" strokeWidth="1.5" />
      </svg>

      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px',
          borderRadius: 9999,
          background: 'rgba(16, 185, 129, 0.14)',
          border: '1px solid rgba(52, 211, 153, 0.28)',
          alignSelf: 'flex-start',
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: 9999,
            background: '#34d399',
            boxShadow: '0 0 8px rgba(52, 211, 153, 0.8)',
            flexShrink: 0,
          }}
        />
        <Text style={{ ...DT.badge, color: '#6ee7b7' }} textStyle={props.textStyle}>
          {props.deltaLabel}
        </Text>
      </div>
    </div>
  );
}

// Q1 Launch Dashboard Shared Space (393x852 logical px):
// Full-bleed deep indigo-to-cobalt hero banner + obsidian KPI bento (giant radial ring + 7-bar velocity sparkline)
// + 2-col bold color bento grid + crisp 2-row live milestone check-off card.
export function ProjectDashboardSpace(props: ProjectDashboardSpaceProps): JSX.Element {
  const { locale, assetUrl, project } = props;
  const copy = projectDashboardCopy(project, locale, props.beatId);
  const p: ProjectDashboardProgress =
    props.animate === false
      ? PROJECT_DASHBOARD_STATE_PROGRESS[props.state ?? 'updated']
      : projectDashboardProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);

  const museLeft = getAsset(project, 'avatar-spaces-muse-left');
  const museRight = getAsset(project, 'avatar-spaces-muse-right');
  const ownMuseAsset = getAsset(project, project.participants.find((part) => part.isOwnMuse)?.avatar);
  const navMuseAvatar = museLeft ?? ownMuseAsset;

  const ringEased = phase(p.ringBoost, 0, 1, easeOut);
  const readinessPct = lerp(72, 88, ringEased);
  const shippedText = ringEased >= 0.45 ? copy.shippedAfter : copy.shippedBefore;
  const checkTint = phase(p.milestoneCheck, 0.1, 0.7);
  const badgeReveal = phase(p.museBadge, 0, 0.9, easeOut);
  const tilePop = phase(p.tilePop, 0, 1, easeOut);
  const tileScale = tilePop > 0 && tilePop < 1 ? lerp(0.95, 1, springPop(tilePop)) : 1;

  const shippedFilled = ringEased >= 0.45 ? 7 : 6;

  const milestoneRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '17px 16px',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="project-dashboard"
      style={{
        position: 'relative',
        width: DASH_SCREEN.width,
        height: DASH_SCREEN.height,
        overflow: 'hidden',
        borderRadius: DASH_SCREEN.radius,
        background: DC.background,
        color: DC.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      {/* Full-bleed Deep Indigo-to-Cobalt Hero Banner */}
      <div
        data-dash="header"
        style={{
          position: 'relative',
          width: DASH_SCREEN.width,
          height: HERO_HEIGHT,
          background: DC.heroGradient,
          borderBottomLeftRadius: 28,
          borderBottomRightRadius: 28,
          overflow: 'hidden',
          boxSizing: 'border-box',
          padding: '112px 20px 18px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          gap: 10,
          boxShadow: '0 10px 28px rgba(29, 78, 216, 0.24)',
        }}
      >
        {/* Atmospheric radial light blooms + subtle architectural grid */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            right: -36,
            top: -24,
            width: 200,
            height: 200,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(56, 189, 248, 0.34) 0%, rgba(56, 189, 248, 0) 70%)',
            pointerEvents: 'none',
          }}
        />
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: -48,
            bottom: -48,
            width: 210,
            height: 210,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(129, 140, 248, 0.3) 0%, rgba(129, 140, 248, 0) 70%)',
            pointerEvents: 'none',
          }}
        />
        <svg
          aria-hidden="true"
          width={DASH_SCREEN.width}
          height={HERO_HEIGHT}
          viewBox={`0 0 ${DASH_SCREEN.width} ${HERO_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.14 }}
        >
          <path d="M0 64H393M0 128H393M98 0V204M196 0V204M294 0V204" stroke="#ffffff" strokeWidth="1" />
        </svg>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%' }}>
          <Text style={{ ...DT.heading, color: DC.white, flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }} textStyle={textStyle}>
            {copy.title}
          </Text>
          <Pill
            label={copy.trendBadge}
            bg={DC.trendPill.bg}
            color={DC.trendPill.text}
            border={DC.trendPill.border}
            text={DT.trend}
            textStyle={textStyle}
            style={{
              padding: '5px 11px',
              boxShadow: '0 0 18px rgba(16, 185, 129, 0.38)',
            }}
            icon={
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2 8.5L5.2 5.3L7.2 7.3L10.2 3.5M10.2 3.5H7.6M10.2 3.5V6.1" stroke="#6ee7b7" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            }
          />
        </div>

        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: 2 }}>
              <InitialBadge initial={copy.memberL} colors={DC.memberL} ringColor="rgba(255,255,255,0.45)" textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
              <InitialBadge initial={copy.memberK} colors={DC.memberK} ringColor="rgba(255,255,255,0.45)" textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
              <InitialBadge initial={copy.memberT} colors={DC.memberT} ringColor="rgba(255,255,255,0.45)" textStyle={textStyle} />
            </div>
            <Pill label={copy.statusBadge} bg={DC.heroChip.bg} color={DC.heroChip.text} border={DC.heroChip.border} textStyle={textStyle} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <MusePairBadges
              leftSrc={assetUrl(museLeft?.path ?? FH_ASSETS.museJollybot)}
              rightSrc={assetUrl(museRight?.path ?? FH_ASSETS.museFox)}
              ringColor="rgba(255,255,255,0.5)"
            />
            <Text style={{ ...DT.footnote, ...footnoteShift, color: 'rgba(255, 255, 255, 0.84)' }} textStyle={textStyle}>
              {copy.musesConnected}
            </Text>
          </div>
        </div>
      </div>

      {/* Main Visual Bento Body */}
      <div
        style={{
          position: 'relative',
          width: DASH_SCREEN.width,
          boxSizing: 'border-box',
          padding: `14px ${CONTENT.paddingX}px 0`,
          display: 'flex',
          flexDirection: 'column',
          gap: CONTENT.gap,
        }}
      >
        {/* KPI Visual Group: Giant Obsidian Ring + Velocity Chart + 2-Col Color Bento */}
        <div data-dash="kpi" style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.gap, width: '100%' }}>
          {/* Giant Visual Hero KPI Bento Card (Dark Obsidian) */}
          <div
            style={{
              width: '100%',
              boxSizing: 'border-box',
              borderRadius: 24,
              background: DC.obsidianGradient,
              border: `1px solid ${DC.obsidianBorder}`,
              boxShadow: '0 14px 32px rgba(15, 23, 42, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
              padding: '18px 16px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 9999,
                    background: DC.emeraldGlow,
                    boxShadow: '0 0 10px rgba(52, 211, 153, 0.9)',
                    flexShrink: 0,
                  }}
                />
                <Text style={{ ...DT.eyebrow, color: '#7dd3fc' }} textStyle={textStyle}>
                  {copy.readinessEyebrow}
                </Text>
              </div>
              <Text style={{ ...DT.eyebrow, color: 'rgba(226, 232, 240, 0.56)' }} textStyle={textStyle}>
                {copy.velocityEyebrow}
              </Text>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%' }}>
              <GlowingReadinessRing pct={readinessPct} textStyle={textStyle} />
              <VelocityChart boost={ringEased} deltaLabel={copy.velocityDelta} textStyle={textStyle} />
            </div>
          </div>

          {/* 2-Column Bold Color Bento Grid */}
          <div
            data-dash="tiles"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: CONTENT.gap,
              width: '100%',
            }}
          >
            {/* Left Tile: Warm Indigo Shipped Stat + Progress Pills */}
            <div
              data-dash="tile-shipped"
              style={{
                borderRadius: 22,
                background: DC.indigoTileBg,
                border: `1px solid ${DC.indigoBorder}`,
                padding: '16px 15px 17px',
                minHeight: 144,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 10,
                boxSizing: 'border-box',
                boxShadow: '0 6px 18px rgba(67, 56, 202, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ ...DT.eyebrow, color: '#3730a3' }} textStyle={textStyle}>
                  {copy.shippedLabel}
                </Text>
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 8,
                    background: 'rgba(67, 56, 202, 0.14)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M2.2 6.4L4.7 8.9L9.8 3.4" stroke="#3730a3" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>
              <Text style={{ ...DT.bentoStat, color: DC.indigoDeep }} textStyle={textStyle}>
                {shippedText}
              </Text>
              {/* 8 mini horizontal progress pills */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
                {Array.from({ length: 8 }).map((_, idx) => {
                  const active = idx < shippedFilled;
                  return (
                    <div
                      key={idx}
                      style={{
                        flex: '1 1 0',
                        height: 8,
                        borderRadius: 9999,
                        background: active ? '#4338ca' : 'rgba(67, 56, 202, 0.18)',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Right Tile: Fresh Emerald Launch Countdown + Live Green Pulse Dot */}
            <div
              data-dash="tile-launch"
              style={{
                borderRadius: 22,
                background: DC.emeraldTileBg,
                border: '1px solid rgba(5, 150, 105, 0.22)',
                padding: '16px 15px 17px',
                minHeight: 144,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 10,
                boxSizing: 'border-box',
                boxShadow: '0 6px 18px rgba(5, 150, 105, 0.1)',
                transform: tileScale !== 1 ? `scale(${tileScale.toFixed(4)})` : undefined,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ ...DT.eyebrow, color: '#047857' }} textStyle={textStyle}>
                  {copy.launchLabel}
                </Text>
                <div
                  style={{
                    position: 'relative',
                    width: 18,
                    height: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 9999,
                      background: 'rgba(16, 185, 129, 0.28)',
                    }}
                  />
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 9999,
                      background: '#059669',
                      boxShadow: '0 0 8px rgba(16, 185, 129, 0.7)',
                    }}
                  />
                </div>
              </div>
              <Text style={{ ...DT.bentoStat, color: DC.emeraldDeep }} textStyle={textStyle}>
                {copy.launchCountdown}
              </Text>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '3px 8px',
                  borderRadius: 9999,
                  background: 'rgba(5, 150, 105, 0.14)',
                  alignSelf: 'flex-start',
                }}
              >
                <Text style={{ ...DT.badge, color: '#065f46' }} textStyle={textStyle}>
                  {copy.launchMeta}
                </Text>
              </div>
            </div>
          </div>
        </div>

        {/* Compact Visual Milestone Check-Off Card (2 bold rows + Updated by Muse pill) */}
        <div data-dash="milestones" style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '2px 2px 0' }}>
            <Text style={{ ...DT.sectionTitle, color: DC.textPrimary }} textStyle={textStyle}>
              {copy.milestonesSection}
            </Text>
            {badgeReveal > 0 ? (
              <Pill
                label={copy.updatedBadge}
                bg={DC.museBadge.bg}
                color={DC.museBadge.text}
                border={DC.museBadge.border}
                textStyle={textStyle}
                style={{
                  opacity: badgeReveal,
                  boxShadow: '0 4px 12px rgba(67, 56, 202, 0.26)',
                  transform: badgeReveal < 1 ? `scale(${lerp(0.84, 1, springPop(badgeReveal)).toFixed(4)})` : undefined,
                }}
              />
            ) : null}
          </div>
          <div
            style={{
              background: DC.card,
              borderRadius: 22,
              border: `1px solid ${DC.indigoBorder}`,
              boxShadow: '0 8px 24px rgba(15, 23, 42, 0.06)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              width: '100%',
              boxSizing: 'border-box',
            }}
          >
            <div data-dash="m1" style={milestoneRowStyle}>
              <Checkbox t={1} />
              <Text
                style={{
                  ...DT.milestoneTitle,
                  color: DC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.milestone1}
              </Text>
              <InitialBadge initial={copy.memberL} colors={DC.memberL} size={28} textStyle={textStyle} />
            </div>
            <div style={{ height: 1, width: '100%', background: DC.divider }} />
            <div
              data-dash="m2"
              style={{
                ...milestoneRowStyle,
                background: checkTint > 0 ? mixColor(DC.card, DC.checkedRow, checkTint) : undefined,
              }}
            >
              <Checkbox t={p.milestoneCheck} />
              <Text
                style={{
                  ...DT.milestoneTitle,
                  color: DC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.milestone2}
              </Text>
              <InitialBadge initial={copy.memberK} colors={DC.memberK} size={28} textStyle={textStyle} />
            </div>
          </div>
        </div>
      </div>

      {/* Translucent Dark-Glass Floating Nav Bar over Hero Banner */}
      <SpaceNavBar
        tone="dark"
        assetUrl={assetUrl}
        labels={{ menu: copy.menu, more: copy.more, avatar: copy.avatar }}
        avatarSrc={navMuseAvatar ? assetUrl(navMuseAvatar.path) : undefined}
      />

      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: HOME_INDICATOR.x,
          top: HOME_INDICATOR.y,
          width: HOME_INDICATOR.width,
          height: HOME_INDICATOR.height,
          borderRadius: HOME_INDICATOR.radius,
          background: DC.homeIndicator,
          transform: `translateX(${HOME_INDICATOR.shiftX}px)`,
        }}
      />
      {props.showPlaceholderLabel && props.placeholderReason ? (
        <div
          data-space-placeholder=""
          lang="en"
          style={{ position: 'absolute', left: 24, right: 24, bottom: 34, display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 20 }}
        >
          <div
            style={{
              padding: '4px 10px',
              borderRadius: 9999,
              background: SPACE_COLORS.placeholderFill,
              color: SPACE_COLORS.placeholderText,
              ...TYPE_PLACEHOLDER,
              letterSpacing: 0.2,
              textAlign: 'center',
            }}
          >
            {`PLACEHOLDER — ${props.placeholderReason}`}
          </div>
        </div>
      ) : null}
    </div>
  );
}
