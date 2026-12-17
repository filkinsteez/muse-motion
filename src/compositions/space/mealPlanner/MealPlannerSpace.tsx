import { useState, type CSSProperties, type JSX, type ReactNode } from 'react';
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
import { mealPlannerCopy } from './copy';
import {
  MEAL_PLANNER_STATE_PROGRESS,
  mealPlannerProgress,
  phase,
  type MealPlannerProgress,
  type MealPlannerState,
} from './timeline';
import {
  CHIP,
  CONTENT,
  HERO_HEIGHT,
  HOME_INDICATOR,
  MC,
  MEAL_ASSETS,
  MEAL_SCREEN,
  MT,
  PERSON,
  RECIPE_CARD_HEIGHT,
  SYMBOL_FONT,
} from './tokens';

export interface MealPlannerSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  state?: MealPlannerState;
  placeholderReason?: string;
}

type TextStyle = CSSProperties;
const easeOut = EASINGS.easeOutCubic;

const ring = (width: number, color: string = MC.white): CSSProperties => ({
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
}): JSX.Element {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: `${CHIP.paddingY}px ${CHIP.paddingX}px`,
        borderRadius: CHIP.radius,
        background: props.bg,
        border: props.border ? `1px solid ${props.border}` : undefined,
        flexShrink: 0,
        ...props.style,
      }}
    >
      <p style={{ margin: 0, whiteSpace: 'nowrap', ...(props.text ?? MT.badge), color: props.color, ...props.textStyle }}>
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
      data-meal-badge="initial"
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 9999,
        background: props.colors.bg,
        ...ring(PERSON.border, props.ringColor ?? MC.white),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <Text style={{ ...MT.initial24, color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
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
      <div style={{ ...circle, ...ring(MUSE_PAIR.border, props.ringColor ?? MC.white) }}>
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
          background: MC.checkboxEmpty,
          border: '1.5px solid rgba(28, 25, 23, 0.1)',
          boxSizing: 'border-box',
        }}
      />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 26,
            background: 'linear-gradient(135deg, #228b4e 0%, #166534 100%)',
            boxShadow: '0 4px 10px rgba(22, 101, 52, 0.3)',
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

// Editorial photo layer with warm gradient fallback when the generated PNG is not yet on disk.
function EditorialPhoto(props: {
  src: string;
  fallbackGradient: string;
  fallbackArt?: ReactNode;
}): JSX.Element {
  const [failed, setFailed] = useState(false);
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: props.fallbackGradient,
        overflow: 'hidden',
      }}
    >
      {props.fallbackArt}
      {!failed ? (
        <ReadyImage
          src={props.src}
          onError={() => setFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      ) : null}
    </div>
  );
}

function SalmonHeroFallbackArt(): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="393"
      height={HERO_HEIGHT}
      viewBox={`0 0 393 ${HERO_HEIGHT}`}
      fill="none"
      style={{ position: 'absolute', inset: 0, opacity: 0.92 }}
    >
      <circle cx="318" cy="116" r="118" fill="rgba(255, 234, 198, 0.18)" />
      <circle cx="294" cy="136" r="82" fill="#faf5ec" opacity="0.22" />
      <circle cx="294" cy="136" r="64" fill="#fffaf2" opacity="0.16" />
      {/* Stylized grilled salmon fillet + lemon + asparagus */}
      <path d="M242 156L318 94" stroke="#65b87a" strokeWidth="7" strokeLinecap="round" opacity="0.72" />
      <path d="M258 172L332 110" stroke="#4ea064" strokeWidth="7" strokeLinecap="round" opacity="0.72" />
      <rect x="248" y="114" width="84" height="44" rx="22" transform="rotate(-18 248 114)" fill="#f2845c" opacity="0.88" />
      <path d="M266 131L282 145M286 123L302 137M306 115L322 129" stroke="#ffe0cc" strokeWidth="4" strokeLinecap="round" opacity="0.8" />
      <circle cx="332" cy="158" r="22" fill="#fbcf4c" opacity="0.88" />
      <circle cx="332" cy="158" r="14" fill="#ffeb99" opacity="0.85" />
    </svg>
  );
}

function RecipeCardFallbackArt(props: { variant: 'tacos' | 'pasta' }): JSX.Element {
  if (props.variant === 'tacos') {
    return (
      <svg
        aria-hidden="true"
        width="176"
        height={RECIPE_CARD_HEIGHT}
        viewBox={`0 0 176 ${RECIPE_CARD_HEIGHT}`}
        fill="none"
        style={{ position: 'absolute', inset: 0, opacity: 0.9 }}
      >
        <circle cx="132" cy="74" r="76" fill="rgba(255, 237, 213, 0.16)" />
        {/* Warm street taco silhouette */}
        <path d="M40 120C40 76 74 48 112 48C136 48 154 64 156 88L40 120Z" fill="#fcd37d" opacity="0.78" />
        <path d="M52 108C66 86 96 76 134 80" stroke="#4ade80" strokeWidth="8" strokeLinecap="round" opacity="0.78" />
        <circle cx="122" cy="64" r="16" fill="#bef264" opacity="0.78" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      width="176"
      height={RECIPE_CARD_HEIGHT}
      viewBox={`0 0 176 ${RECIPE_CARD_HEIGHT}`}
      fill="none"
      style={{ position: 'absolute', inset: 0, opacity: 0.9 }}
    >
      <circle cx="124" cy="76" r="74" fill="rgba(220, 252, 231, 0.16)" />
      {/* Ceramic bowl + pasta ribbons + basil */}
      <circle cx="100" cy="96" r="46" fill="rgba(255, 255, 255, 0.16)" />
      <path d="M68 92C82 74 114 74 128 92M74 106C90 90 112 90 124 106" stroke="#fde68a" strokeWidth="7" strokeLinecap="round" opacity="0.82" />
      <circle cx="118" cy="74" r="10" fill="#ef4444" opacity="0.82" />
      <circle cx="80" cy="84" r="9" fill="#86efac" opacity="0.82" />
    </svg>
  );
}

function RecipePhotoCard(props: {
  id: string;
  day: string;
  dayColors: { bg: string; text: string };
  dayShort: string;
  title: string;
  meta: string;
  photoSrc: string;
  fallbackGradient: string;
  fallbackVariant: 'tacos' | 'pasta';
  memberInitial: string;
  memberColors: { bg: string; text: string };
  textStyle: TextStyle;
}): JSX.Element {
  return (
    <div
      data-meal={props.id}
      style={{
        position: 'relative',
        height: RECIPE_CARD_HEIGHT,
        borderRadius: 22,
        overflow: 'hidden',
        boxShadow: '0 10px 24px rgba(32, 22, 12, 0.14)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 11,
        boxSizing: 'border-box',
      }}
    >
      <EditorialPhoto
        src={props.photoSrc}
        fallbackGradient={props.fallbackGradient}
        fallbackArt={<RecipeCardFallbackArt variant={props.fallbackVariant} />}
      />
      {/* Bottom editorial gradient scrim */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 128,
          background: MC.cardScrim,
          pointerEvents: 'none',
        }}
      />

      {/* Top row: Day pill + Member monogram */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
        <Pill
          label={props.day}
          bg={props.dayColors.bg}
          color={props.dayColors.text}
          text={MT.dayPill}
          textStyle={props.textStyle}
          style={{ padding: '4px 9px', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.14)' }}
        />
        <InitialBadge
          initial={props.memberInitial}
          colors={props.memberColors}
          ringColor="rgba(255,255,255,0.6)"
          size={24}
          textStyle={props.textStyle}
        />
      </div>

      {/* Bottom text over scrim */}
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Text
          style={{
            ...MT.recipeTitle,
            color: MC.white,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textShadow: '0 1px 6px rgba(0, 0, 0, 0.35)',
          }}
          textStyle={props.textStyle}
        >
          {`${props.dayShort} · ${props.title}`}
        </Text>
        <Text
          style={{
            ...MT.footnote,
            color: 'rgba(255, 255, 255, 0.86)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          textStyle={props.textStyle}
        >
          {props.meta}
        </Text>
      </div>
    </div>
  );
}

// Weekly Meal Planner Shared Space (393x852 logical px):
// Full-bleed photographic Lemon Herb Salmon hero + 2-column photographic recipe bento cards
// + bold compact animated grocery check-off card with "Added by Muse" sage pill.
export function MealPlannerSpace(props: MealPlannerSpaceProps): JSX.Element {
  const { locale, assetUrl, project } = props;
  const copy = mealPlannerCopy(project, locale, props.beatId);
  const p: MealPlannerProgress =
    props.animate === false ? MEAL_PLANNER_STATE_PROGRESS[props.state ?? 'synced'] : mealPlannerProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);

  const museLeft = getAsset(project, 'avatar-spaces-muse-left');
  const museRight = getAsset(project, 'avatar-spaces-muse-right');
  const ownMuseAsset = getAsset(project, project.participants.find((part) => part.isOwnMuse)?.avatar);
  const navMuseAvatar = museLeft ?? ownMuseAsset;

  const salmonAsset = getAsset(project, 'space-meal-salmon');
  const tacosAsset = getAsset(project, 'space-meal-tacos');
  const pastaAsset = getAsset(project, 'space-meal-pasta');
  const salmonSrc = assetUrl(salmonAsset?.path ?? MEAL_ASSETS.salmonHero);
  const tacosSrc = assetUrl(tacosAsset?.path ?? MEAL_ASSETS.tacosThumb);
  const pastaSrc = assetUrl(pastaAsset?.path ?? MEAL_ASSETS.pastaThumb);

  const checkTint1 = phase(p.groceryCheck1, 0.1, 0.7);
  const checkTint2 = phase(p.groceryCheck2, 0.1, 0.7);
  const badgeReveal = phase(p.museBadge, 0, 0.9, easeOut);
  const addedReveal = phase(p.addedItem, 0, 0.85, easeOut);

  const groceryRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '14.5px 15px',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="meal-planner"
      style={{
        position: 'relative',
        width: MEAL_SCREEN.width,
        height: MEAL_SCREEN.height,
        overflow: 'hidden',
        borderRadius: MEAL_SCREEN.radius,
        background: MC.background,
        color: MC.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      {/* Full-Bleed Photographic Hero Card */}
      <div
        data-meal="tonight"
        style={{
          position: 'relative',
          width: MEAL_SCREEN.width,
          height: HERO_HEIGHT,
          borderBottomLeftRadius: 28,
          borderBottomRightRadius: 28,
          overflow: 'hidden',
          boxSizing: 'border-box',
          padding: '112px 18px 18px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          gap: 9,
          boxShadow: '0 12px 30px rgba(48, 24, 8, 0.2)',
        }}
      >
        <EditorialPhoto
          src={salmonSrc}
          fallbackGradient={MC.heroFallback}
          fallbackArt={<SalmonHeroFallbackArt />}
        />
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 204,
            background: MC.heroScrim,
            pointerEvents: 'none',
          }}
        />

        {/* Tonight's dish pill + prep time pill */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
          <Pill
            label={`${copy.tonightEyebrow} · ${copy.tonightTitle}`}
            bg={MC.tonightPill.bg}
            color={MC.tonightPill.text}
            border={MC.tonightPill.border}
            textStyle={textStyle}
            style={{
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              padding: '5px 11px',
              maxWidth: 256,
              overflow: 'hidden',
            }}
          />
          <Pill
            label={copy.tonightReady}
            bg={MC.ready.bg}
            color={MC.ready.text}
            textStyle={textStyle}
            style={{
              padding: '5px 11px',
              boxShadow: '0 4px 14px rgba(22, 163, 74, 0.42)',
            }}
          />
        </div>

        {/* Hero Title + Monograms */}
        <div data-meal="header" style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
          <Text
            style={{
              ...MT.heading,
              color: MC.white,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textShadow: '0 2px 10px rgba(0, 0, 0, 0.35)',
            }}
            textStyle={textStyle}
          >
            {copy.title}
          </Text>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', padding: 2 }}>
                <InitialBadge initial={copy.memberS} colors={MC.memberS} ringColor="rgba(255,255,255,0.5)" textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
                <InitialBadge initial={copy.memberE} colors={MC.memberE} ringColor="rgba(255,255,255,0.5)" textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
                <InitialBadge initial={copy.memberM} colors={MC.memberM} ringColor="rgba(255,255,255,0.5)" textStyle={textStyle} />
              </div>
              <Pill label={copy.weekBadge} bg={MC.heroChip.bg} color={MC.heroChip.text} border={MC.heroChip.border} textStyle={textStyle} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <MusePairBadges
                leftSrc={assetUrl(museLeft?.path ?? FH_ASSETS.museJollybot)}
                rightSrc={assetUrl(museRight?.path ?? FH_ASSETS.museFox)}
                ringColor="rgba(255,255,255,0.5)"
              />
              <Text style={{ ...MT.footnote, ...footnoteShift, color: 'rgba(255, 255, 255, 0.85)' }} textStyle={textStyle}>
                {copy.musesConnected}
              </Text>
            </div>
          </div>
        </div>
      </div>

      {/* Main Editorial Bento Body */}
      <div
        style={{
          position: 'relative',
          width: MEAL_SCREEN.width,
          boxSizing: 'border-box',
          padding: `14px ${CONTENT.paddingX}px 0`,
          display: 'flex',
          flexDirection: 'column',
          gap: CONTENT.gap,
        }}
      >
        {/* 2-Column Photographic Recipe Bento Cards */}
        <div data-meal="week" style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '0 2px' }}>
            <Text style={{ ...MT.sectionTitle, color: MC.textPrimary }} textStyle={textStyle}>
              {copy.weekSection}
            </Text>
            <Pill label={copy.weekCount} bg={MC.weekBadge.bg} color={MC.weekBadge.text} textStyle={textStyle} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, width: '100%' }}>
            <RecipePhotoCard
              id="day1"
              day={copy.day1Label}
              dayShort="Tue"
              dayColors={MC.dayTue}
              title={copy.day1Title}
              meta={copy.day1Meta}
              photoSrc={tacosSrc}
              fallbackGradient={MC.tacosFallback}
              fallbackVariant="tacos"
              memberInitial={copy.memberE}
              memberColors={MC.memberE}
              textStyle={textStyle}
            />
            <RecipePhotoCard
              id="day2"
              day={copy.day2Label}
              dayShort="Wed"
              dayColors={MC.dayWed}
              title={copy.day2Title}
              meta={copy.day2Meta}
              photoSrc={pastaSrc}
              fallbackGradient={MC.pastaFallback}
              fallbackVariant="pasta"
              memberInitial={copy.memberS}
              memberColors={MC.memberS}
              textStyle={textStyle}
            />
          </div>
        </div>

        {/* Bold Compact Visual Prep / Grocery Card */}
        <div data-meal="groceries" style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', padding: '2px 2px 0' }}>
            <Text style={{ ...MT.sectionTitle, color: MC.textPrimary }} textStyle={textStyle}>
              {copy.grocerySection}
            </Text>
            {badgeReveal > 0 ? (
              <Pill
                label={copy.groceryAddedBadge}
                bg={MC.museBadge.bg}
                color={MC.museBadge.text}
                border={MC.museBadge.border}
                textStyle={textStyle}
                style={{
                  opacity: badgeReveal,
                  boxShadow: '0 4px 12px rgba(30, 107, 63, 0.28)',
                  transform: badgeReveal < 1 ? `scale(${lerp(0.84, 1, springPop(badgeReveal)).toFixed(4)})` : undefined,
                }}
              />
            ) : null}
          </div>
          <div
            style={{
              background: MC.card,
              borderRadius: 22,
              border: `1px solid ${MC.groceryBorder}`,
              boxShadow: '0 8px 24px rgba(38, 28, 16, 0.07)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              width: '100%',
              boxSizing: 'border-box',
            }}
          >
            <div
              data-meal="grocery1"
              style={{
                ...groceryRowStyle,
                background: checkTint1 > 0 ? mixColor(MC.card, MC.checkedRow, checkTint1) : undefined,
              }}
            >
              <Checkbox t={p.groceryCheck1} />
              <Text
                style={{
                  ...MT.groceryTitle,
                  color: MC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery1}
              </Text>
              <InitialBadge initial={copy.memberS} colors={MC.memberS} size={26} textStyle={textStyle} />
            </div>
            <div style={{ height: 1, width: '100%', background: MC.divider }} />
            <div
              data-meal="grocery2"
              style={{
                ...groceryRowStyle,
                background: checkTint2 > 0 ? mixColor(MC.card, MC.checkedRow, checkTint2) : undefined,
              }}
            >
              <Checkbox t={p.groceryCheck2} />
              <Text
                style={{
                  ...MT.groceryTitle,
                  color: MC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery2}
              </Text>
              <InitialBadge initial={copy.memberE} colors={MC.memberE} size={26} textStyle={textStyle} />
            </div>
            <div style={{ height: 1, width: '100%', background: MC.divider }} />
            <div
              data-meal="grocery3"
              style={{
                ...groceryRowStyle,
                opacity: lerp(0.55, 1, addedReveal),
                transform: addedReveal < 1 ? `translateY(${(4 * (1 - addedReveal)).toFixed(2)}px)` : undefined,
              }}
            >
              <Checkbox t={0} />
              <Text
                style={{
                  ...MT.groceryTitle,
                  color: MC.textPrimary,
                  flex: '1 1 0',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.grocery3}
              </Text>
              <InitialBadge initial={copy.memberM} colors={MC.memberM} size={26} textStyle={textStyle} />
            </div>
          </div>
        </div>
      </div>

      {/* Translucent Dark-Glass Floating Nav Bar over Hero Photo */}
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
          background: MC.homeIndicator,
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
