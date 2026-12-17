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
import { girlsCopy } from './copy';
import {
  GIRLS_STATE_PROGRESS,
  girlsMountainWeekendProgress,
  phase,
  type GirlsProgress,
  type GirlsState,
} from './timeline';
import {
  CHIP,
  CONTENT,
  GC,
  GIRLS_ASSETS,
  GIRLS_SCREEN,
  GT,
  HERO_HEIGHT,
  HOME_INDICATOR,
  PERSON,
  SYMBOL_FONT,
} from './tokens';

export interface GirlsMountainWeekendSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  /** Render human portrait photos inside member badges when assets exist (default true; false uses crisp Figma circular initial badges). */
  showHumanPhotos?: boolean;
  state?: GirlsState;
  placeholderReason?: string;
}

type TextStyle = CSSProperties;
type TrailVariant = 'scenic' | 'popular' | 'sunset';

const easeOut = EASINGS.easeOutCubic;
const cardStyle: CSSProperties = {
  background: GC.card,
  border: `1px solid ${GC.divider}`,
  borderRadius: 20,
  boxSizing: 'border-box',
  width: '100%',
  overflow: 'hidden',
  boxShadow: '0 6px 20px rgba(16, 40, 24, 0.06)',
};
const ring = (width: number, color: string = GC.white): CSSProperties => ({ boxShadow: `0 0 0 ${width}px ${color}` });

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
}): JSX.Element {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: `${CHIP.paddingY}px ${CHIP.paddingX}px`,
        borderRadius: CHIP.radius,
        background: props.bg,
        border: props.border ? `1px solid ${props.border}` : undefined,
        flexShrink: 0,
        ...props.style,
      }}
    >
      <p style={{ margin: 0, whiteSpace: 'nowrap', ...(props.text ?? GT.badge), color: props.color, ...props.textStyle }}>
        {withSymbols(props.label)}
      </p>
    </div>
  );
}

function MemberBadge(props: {
  initial: string;
  colors: { bg: string; text: string };
  photoSrc?: string;
  ringColor?: string;
  textStyle: TextStyle;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <div
      data-girls-member-badge={props.photoSrc ? 'photo' : 'initial'}
      style={{
        position: 'relative',
        width: PERSON.size,
        height: PERSON.size,
        borderRadius: 9999,
        background: props.colors.bg,
        overflow: 'hidden',
        ...ring(PERSON.border, props.ringColor ?? GC.white),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      {props.photoSrc ? (
        <ReadyImage src={props.photoSrc} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <Text style={{ ...GT.initial24, color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
          {props.initial}
        </Text>
      )}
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
      <div style={{ ...circle, ...ring(MUSE_PAIR.border, props.ringColor ?? GC.white) }}>
        <ReadyImage src={props.rightSrc} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </div>
    </div>
  );
}

function Checkbox(props: { t: number }): JSX.Element {
  const on = phase(props.t, 0, 0.5, easeOut);
  const draw = phase(props.t, 0.2, 0.78);
  return (
    <div style={{ position: 'relative', width: 22, height: 22, flexShrink: 0 }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 22,
          background: GC.checkboxEmpty,
          border: '1.5px solid rgba(16, 33, 22, 0.1)',
          boxSizing: 'border-box',
        }}
      />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 22,
            background: 'linear-gradient(135deg, #228b4e 0%, #166534 100%)',
            boxShadow: '0 3px 8px rgba(22, 101, 52, 0.28)',
            overflow: 'hidden',
            opacity: on,
            transform: on < 1 ? `scale(${lerp(0.7, 1, springPop(on))})` : undefined,
          }}
        >
          <DrawnCheck icon={CHECKS.checkbox} size={13} t={draw} style={{ position: 'absolute', left: 4.5, top: 4.5 }} />
        </div>
      ) : null}
    </div>
  );
}

function TrailIcon(props: { variant: TrailVariant }): JSX.Element {
  let bg: string;
  let stroke: string;
  switch (props.variant) {
    case 'scenic':
      bg = 'linear-gradient(145deg, #dcfce7 0%, #bbf7d0 100%)';
      stroke = '#166534';
      break;
    case 'popular':
      bg = 'linear-gradient(145deg, #dbeafe 0%, #bfdbfe 100%)';
      stroke = '#1d4ed8';
      break;
    case 'sunset':
      bg = 'linear-gradient(145deg, #fef3c7 0%, #fde68a 100%)';
      stroke = '#b45309';
      break;
    default: {
      const unhandled: never = props.variant;
      throw new Error(`Unhandled TrailVariant: ${String(unhandled)}`);
    }
  }
  return (
    <div
      style={{
        width: 36,
        height: 36,
        borderRadius: 11,
        background: bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none">
        <path d="M3 19L9.2 8.8L13.6 15.2L16.4 11.4L21 19H3Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="17.5" cy="6.5" r="2.2" fill={stroke} opacity="0.8" />
      </svg>
    </div>
  );
}

function HikeRow(props: {
  id: string;
  name: string;
  meta: string;
  tag: string;
  tagColors: { bg: string; text: string };
  variant: TrailVariant;
  t: number;
  textStyle: TextStyle;
  divider?: boolean;
}): JSX.Element {
  const appear = phase(props.t, 0, 0.85, easeOut);
  const pop = phase(props.t, 0.25, 1, easeOut);
  return (
    <div
      data-girls={props.id}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 11,
        padding: '11.5px 14px',
        borderTop: props.divider ? `1px solid ${GC.divider}` : undefined,
        opacity: appear,
        transform: appear < 1 ? `translateY(${(10 * (1 - appear)).toFixed(2)}px)` : undefined,
      }}
    >
      <TrailIcon variant={props.variant} />
      <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Text style={{ ...GT.body, color: GC.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis' }} textStyle={props.textStyle}>
          {props.name}
        </Text>
        <Text style={{ ...GT.footnote, color: GC.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis' }} textStyle={props.textStyle}>
          {props.meta}
        </Text>
      </div>
      <Pill
        label={props.tag}
        bg={props.tagColors.bg}
        color={props.tagColors.text}
        textStyle={props.textStyle}
        style={pop < 1 ? { transform: `scale(${lerp(0.84, 1, springPop(pop)).toFixed(4)})` } : undefined}
      />
    </div>
  );
}

function AlpineStatTile(props: { eyebrow: string; value: string; textStyle: TextStyle }): JSX.Element {
  return (
    <div
      style={{
        flex: '1 1 0',
        minWidth: 0,
        borderRadius: 15,
        background: GC.statTileBg,
        border: `1px solid ${GC.statTileBorder}`,
        padding: '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        boxSizing: 'border-box',
        boxShadow: '0 6px 16px rgba(13, 30, 20, 0.16)',
      }}
    >
      <Text style={{ ...GT.statEyebrow, color: GC.statEyebrow }} textStyle={props.textStyle}>
        {props.eyebrow}
      </Text>
      <Text style={{ ...GT.statValue, color: GC.white, overflow: 'hidden', textOverflow: 'ellipsis' }} textStyle={props.textStyle}>
        {props.value}
      </Text>
    </div>
  );
}

// Girls' Mountain Weekend 2027 Shared Space (393x852 logical px):
// Full-bleed Lake-Tahoe-style alpine A-frame cabin hero + dark alpine stat strip
// + live Grocery List check-off -> animated addition of the curated "Hikes nearby" module.
export function GirlsMountainWeekendSpace(props: GirlsMountainWeekendSpaceProps): JSX.Element {
  const { locale, assetUrl, project } = props;
  const copy = girlsCopy(project, locale, props.beatId);
  const p: GirlsProgress =
    props.animate === false ? GIRLS_STATE_PROGRESS[props.state ?? 'hikes-added'] : girlsMountainWeekendProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);

  const cabinAsset = getAsset(project, 'space-girls-cabin');
  const cabinSrc = assetUrl(cabinAsset?.path ?? GIRLS_ASSETS.cabin);
  const showHumanPhotos = props.showHumanPhotos !== false;
  const mayaAvatar = showHumanPhotos ? getAsset(project, 'avatar-spaces-maya') : undefined;
  const allyAvatar = showHumanPhotos ? getAsset(project, 'avatar-spaces-ally') : undefined;
  const museLeft = getAsset(project, 'avatar-spaces-muse-left');
  const museRight = getAsset(project, 'avatar-spaces-muse-right');
  const ownMuseAsset = getAsset(project, project.participants.find((part) => part.isOwnMuse)?.avatar);
  const navMuseAvatar = museLeft ?? ownMuseAsset;

  const checkTint = phase(p.groceryCheck, 0.1, 0.7);
  const hikesReveal = phase(p.hikesCard, 0, 0.9, easeOut);
  const hikesBadgePop = phase(p.hikesCard, 0.25, 1, easeOut);

  const groceryRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10.5px 14px',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="girls-mountain-weekend"
      style={{
        position: 'relative',
        width: GIRLS_SCREEN.width,
        height: GIRLS_SCREEN.height,
        overflow: 'hidden',
        borderRadius: GIRLS_SCREEN.radius,
        background: GC.background,
        color: GC.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      {/* Full-Bleed Alpine A-Frame Cabin Hero Banner (Tahoe style) */}
      <div
        data-girls="cabin"
        style={{
          position: 'relative',
          width: GIRLS_SCREEN.width,
          height: HERO_HEIGHT,
          borderBottomLeftRadius: 28,
          borderBottomRightRadius: 28,
          overflow: 'hidden',
          boxSizing: 'border-box',
          padding: '110px 18px 16px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          gap: 8,
          background: '#173222',
          boxShadow: '0 12px 28px rgba(12, 32, 20, 0.22)',
        }}
      >
        <ReadyImage
          src={cabinSrc}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: '50% 45%',
            display: 'block',
          }}
        />
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 204,
            background: GC.heroScrim,
            pointerEvents: 'none',
          }}
        />

        {/* Status pills row */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
          <Pill
            label={copy.cabinBooked}
            bg={GC.booked.bg}
            color={GC.booked.text}
            textStyle={textStyle}
            style={{
              padding: '4.5px 11px',
              boxShadow: '0 4px 12px rgba(22, 163, 74, 0.4)',
            }}
          />
          <Pill
            label={copy.yearBadge}
            bg={GC.heroChip.bg}
            color={GC.heroChip.text}
            border={GC.heroChip.border}
            textStyle={textStyle}
            style={{
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              padding: '4.5px 10px',
            }}
          />
        </div>

        {/* Hero Title + Cabin Name + Member Badges */}
        <div data-girls="header" style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
          <Text
            style={{
              ...GT.heading,
              color: GC.white,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textShadow: '0 2px 10px rgba(0, 0, 0, 0.42)',
            }}
            textStyle={textStyle}
          >
            {copy.title}
          </Text>
          <Text
            style={{
              ...GT.footnoteSemibold,
              color: 'rgba(220, 245, 228, 0.92)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            textStyle={textStyle}
          >
            {`${copy.cabinName} · ${copy.cabinMeta}`}
          </Text>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 6, marginTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', padding: 2 }}>
                <MemberBadge
                  initial={copy.memberA}
                  colors={GC.memberA}
                  photoSrc={mayaAvatar ? assetUrl(mayaAvatar.path) : undefined}
                  ringColor="rgba(255,255,255,0.52)"
                  textStyle={textStyle}
                  style={{ marginRight: PERSON.overlap }}
                />
                <MemberBadge
                  initial={copy.memberB}
                  colors={GC.memberB}
                  photoSrc={allyAvatar ? assetUrl(allyAvatar.path) : undefined}
                  ringColor="rgba(255,255,255,0.52)"
                  textStyle={textStyle}
                  style={{ marginRight: PERSON.overlap }}
                />
                <MemberBadge
                  initial={copy.memberC}
                  colors={GC.memberC}
                  ringColor="rgba(255,255,255,0.52)"
                  textStyle={textStyle}
                />
              </div>
              <Pill label={copy.friendsCount} bg={GC.heroChip.bg} color={GC.heroChip.text} border={GC.heroChip.border} textStyle={textStyle} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <MusePairBadges
                leftSrc={assetUrl(museLeft?.path ?? FH_ASSETS.museJollybot)}
                rightSrc={assetUrl(museRight?.path ?? FH_ASSETS.museFox)}
                ringColor="rgba(255,255,255,0.52)"
              />
              <Text style={{ ...GT.footnote, ...footnoteShift, color: 'rgba(255, 255, 255, 0.84)' }} textStyle={textStyle}>
                {copy.musesConnected}
              </Text>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Stack */}
      <div
        style={{
          position: 'relative',
          width: GIRLS_SCREEN.width,
          boxSizing: 'border-box',
          padding: `12px ${CONTENT.paddingX}px 0`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: CONTENT.gap,
        }}
      >
        {/* 3-Tile Dark Alpine Stat Strip (Tahoe style) */}
        <div data-girls="stats" style={{ display: 'flex', alignItems: 'stretch', gap: 8, width: '100%' }}>
          <AlpineStatTile eyebrow={copy.stayLabel} value={copy.stayValue} textStyle={textStyle} />
          <AlpineStatTile eyebrow={copy.baseLabel} value={copy.baseValue} textStyle={textStyle} />
          <AlpineStatTile eyebrow={copy.datesLabel} value={copy.datesValue} textStyle={textStyle} />
        </div>

        {/* Module 2: Grocery List */}
        <div data-girls="groceries" style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '0 2px' }}>
            <Text style={{ ...GT.sectionTitle, color: GC.textPrimary }} textStyle={textStyle}>
              {copy.grocerySection}
            </Text>
            <Pill label={copy.groceryCount} bg={GC.countPill.bg} color={GC.countPill.text} textStyle={textStyle} />
          </div>
          <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column' }}>
            <div
              data-girls="grocery1"
              style={{
                ...groceryRowStyle,
                background: checkTint > 0 ? mixColor(GC.card, GC.checkedRow, checkTint) : undefined,
              }}
            >
              <Checkbox t={p.groceryCheck} />
              <Text
                style={{
                  ...GT.subheadMedium,
                  color: GC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery1}
              </Text>
              <MemberBadge
                initial={copy.memberB}
                colors={GC.memberB}
                photoSrc={allyAvatar ? assetUrl(allyAvatar.path) : undefined}
                textStyle={textStyle}
              />
            </div>
            <div style={{ height: 1, width: '100%', background: GC.divider }} />
            <div data-girls="grocery2" style={groceryRowStyle}>
              <Checkbox t={0} />
              <Text
                style={{
                  ...GT.subheadMedium,
                  color: GC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery2}
              </Text>
              <MemberBadge
                initial={copy.memberA}
                colors={GC.memberA}
                photoSrc={mayaAvatar ? assetUrl(mayaAvatar.path) : undefined}
                textStyle={textStyle}
              />
            </div>
            <div style={{ height: 1, width: '100%', background: GC.divider }} />
            <div data-girls="grocery3" style={groceryRowStyle}>
              <Checkbox t={0} />
              <Text
                style={{
                  ...GT.subheadMedium,
                  color: GC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery3}
              </Text>
              <MemberBadge initial={copy.memberC} colors={GC.memberC} textStyle={textStyle} />
            </div>
          </div>
        </div>

        {/* Module 3: Animated "Hikes nearby" Module Addition */}
        {hikesReveal > 0 ? (
          <div
            data-girls="hikes"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: CONTENT.sectionGap,
              width: '100%',
              opacity: hikesReveal,
              transform: hikesReveal < 1 ? `translateY(${(18 * (1 - hikesReveal)).toFixed(2)}px) scale(${lerp(0.96, 1, hikesReveal).toFixed(4)})` : undefined,
              transformOrigin: 'top center',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '0 2px' }}>
              <Text style={{ ...GT.sectionTitle, color: GC.textPrimary }} textStyle={textStyle}>
                {copy.hikesSection}
              </Text>
              <Pill
                label={copy.hikesAddedBadge}
                bg={GC.museBadge.bg}
                color={GC.museBadge.text}
                border={GC.museBadge.border}
                textStyle={textStyle}
                style={{
                  boxShadow: '0 4px 12px rgba(22, 101, 52, 0.28)',
                  ...(hikesBadgePop < 1 ? { transform: `scale(${lerp(0.84, 1, springPop(hikesBadgePop)).toFixed(4)})` } : {}),
                }}
              />
            </div>
            <div
              style={{
                ...cardStyle,
                border: `1.5px solid ${GC.hikesBorder}`,
                boxShadow: '0 10px 26px rgba(22, 101, 52, 0.1)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <HikeRow
                id="hike1"
                name={copy.hike1Name}
                meta={copy.hike1Meta}
                tag={copy.hike1Tag}
                tagColors={GC.tagScenic}
                variant="scenic"
                t={p.hike1}
                textStyle={textStyle}
              />
              <HikeRow
                id="hike2"
                name={copy.hike2Name}
                meta={copy.hike2Meta}
                tag={copy.hike2Tag}
                tagColors={GC.tagPopular}
                variant="popular"
                t={p.hike2}
                textStyle={textStyle}
                divider
              />
              <HikeRow
                id="hike3"
                name={copy.hike3Name}
                meta={copy.hike3Meta}
                tag={copy.hike3Tag}
                tagColors={GC.tagSunset}
                variant="sunset"
                t={p.hike3}
                textStyle={textStyle}
                divider
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Translucent Dark-Glass Floating Nav Bar over Alpine Cabin Hero */}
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
          background: GC.homeIndicator,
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
