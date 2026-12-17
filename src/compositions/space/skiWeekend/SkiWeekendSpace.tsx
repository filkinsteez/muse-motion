import type { CSSProperties, JSX, ReactNode } from 'react';
import { EASINGS } from '../../../engine/easing';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import { SectionHeader, Text, footnoteShift, type AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import { FH_ASSETS, MUSE_PAIR } from '../familyHub/tokens';
import { CHECKS, DrawnCheck, springPop } from '../motion';
import { SpaceNavBar } from '../SpaceNavBar';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { skiCopy, type SkiCopy } from './copy';
import { SKI_STATE_PROGRESS, phase, skiWeekendProgress, type SkiProgress, type SkiState } from './timeline';
import {
  CABIN_BASELINE_SHIFT,
  CHIP,
  CONTENT,
  HOME_INDICATOR,
  ITINERARY,
  LIFT,
  LODGING,
  NAV_HEIGHT,
  PACKING,
  PERSON,
  SC,
  SKI_ASSETS,
  SKI_SCREEN,
  ST,
  SYMBOL_FONT,
} from './tokens';

export interface SkiWeekendSpaceProps {
  frame: Frame; // space clock; the Before state holds until the cabin is booked
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes `space:<beatId>:<key>` copy overrides
  animate?: boolean; // default true; false shows `state` at every frame
  state?: SkiState; // static state when animate is false (default 'packing')
  placeholderReason?: string;
}

type TextStyle = CSSProperties;
type Rect = { left: number; top: number; width: number; height: number; radius: number };

const easeOut = EASINGS.easeOutCubic;
const card: CSSProperties = { background: SC.card, border: `1px solid ${SC.divider}`, boxSizing: 'border-box', width: '100%', overflow: 'hidden' };
const fade = (opacity: number): CSSProperties => (opacity < 1 ? { opacity } : {});
const footnote13 = (style: CSSProperties): CSSProperties => ({ ...style, ...footnoteShift });

// The ski frames stroke avatars outside their fill; the white ring shows wherever the row doesn't clip it.
const ring = (width: number): CSSProperties => ({ boxShadow: `0 0 0 ${width}px ${SC.white}` });

function Initial(props: { initial: string; colors: { bg: string; text: string }; big?: boolean; textStyle: TextStyle; style?: CSSProperties }): JSX.Element {
  const size = props.big ? PERSON.big : PERSON.size;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 9999,
        background: props.colors.bg,
        ...ring(props.big ? PERSON.bigBorder : PERSON.border),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <Text style={{ ...(props.big ? ST.initial40 : ST.initial24), color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
        {props.initial}
      </Text>
    </div>
  );
}

// Muse avatars crop a 150% image box: inset 0 / -25.5% / -50% / -24.5% of the circle.
function MuseFace(props: { src: string }): JSX.Element {
  const box = MUSE_PAIR.size;
  return (
    <div style={{ position: 'absolute', inset: 0, borderRadius: 9999, overflow: 'hidden' }}>
      <ReadyImage
        src={props.src}
        style={{ position: 'absolute', left: -0.245 * box, top: 0, width: box * 1.5, height: box * 1.5, maxWidth: 'none', objectFit: 'cover', display: 'block' }}
      />
    </div>
  );
}

function MusePair(props: { assetUrl: AssetUrl }): JSX.Element {
  const circle: CSSProperties = { position: 'relative', width: MUSE_PAIR.size, height: MUSE_PAIR.size, borderRadius: 9999, flexShrink: 0 };
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
      <div style={{ ...circle, marginRight: MUSE_PAIR.overlap }}>
        <MuseFace src={props.assetUrl(FH_ASSETS.museJollybot)} />
      </div>
      <div style={{ ...circle, ...ring(MUSE_PAIR.border) }}>
        <MuseFace src={props.assetUrl(SKI_ASSETS.musePenguin)} />
      </div>
    </div>
  );
}

// Check marks in a label are set in SYMBOL_FONT; the rest stays in the screen's font stack.
function withSymbols(label: string): ReactNode {
  const parts = label.split(/([✓✔])/);
  if (parts.length === 1) return label;
  return parts.map((part, i) => (i % 2 === 1 ? <span key={i} style={{ fontFamily: SYMBOL_FONT }}>{part}</span> : part));
}

function Pill(props: { label: string; bg: string; color: string; text: CSSProperties; paddingY?: number; textStyle: TextStyle; style?: CSSProperties }): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        padding: `${props.paddingY ?? CHIP.paddingY}px ${CHIP.paddingX}px`,
        borderRadius: CHIP.radius,
        background: props.bg,
        flexShrink: 0,
        ...props.style,
      }}
    >
      <p style={{ margin: 0, whiteSpace: 'nowrap', ...props.text, color: props.color, ...props.textStyle }}>{withSymbols(props.label)}</p>
    </div>
  );
}

function Photo(props: { src: string; rect: Rect; style?: CSSProperties }): JSX.Element {
  const { rect } = props;
  return (
    <div
      style={{
        position: 'absolute',
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        borderRadius: rect.radius,
        overflow: 'hidden',
        ...props.style,
      }}
    >
      <ReadyImage src={props.src} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block', maxWidth: 'none' }} />
    </div>
  );
}

function Heading(props: { copy: SkiCopy; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, textStyle } = props;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.headingGap, width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
        <Text style={{ ...ST.heading, color: SC.textPrimary }} textStyle={textStyle}>
          {copy.title}
        </Text>
        <Pill label={copy.dates} bg={SC.dateChip} color={SC.chipText} text={footnote13(ST.footnoteSemibold)} textStyle={textStyle} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
            <Initial initial={copy.memberA} colors={SC.memberA} textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
            <Initial initial={copy.memberB} colors={SC.memberB} textStyle={textStyle} />
          </div>
          <Text style={{ ...ST.subheadMedium, color: SC.textPrimary }} textStyle={textStyle}>
            {copy.sharedWith}
          </Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden' }}>
          <MusePair assetUrl={props.assetUrl} />
          <Text style={{ ...footnote13(ST.footnote), color: SC.textSecondary }} textStyle={textStyle}>
            {copy.musesConnected}
          </Text>
        </div>
      </div>
    </div>
  );
}

function Option(props: { name: string; type: string; price: string; photo?: string; textStyle: TextStyle; style?: CSSProperties }): JSX.Element {
  const o = LODGING.before.option;
  const photo = LODGING.photo.before;
  const { textStyle } = props;
  return (
    <div
      style={{
        flex: '1 0 0',
        minWidth: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: o.gap,
        padding: `${o.paddingY}px ${o.paddingX}px`,
        borderRadius: o.radius,
        background: SC.optionTile,
        overflow: 'hidden',
        ...props.style,
      }}
    >
      <div style={{ position: 'relative', width: '100%', height: photo.height, borderRadius: photo.radius, overflow: 'hidden', flexShrink: 0 }}>
        {props.photo ? (
          <ReadyImage src={props.photo} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block', maxWidth: 'none' }} />
        ) : null}
      </div>
      <Text style={{ ...footnote13(ST.footnoteSemibold), color: SC.textPrimary }} textStyle={textStyle}>
        {props.name}
      </Text>
      <Text style={{ ...footnote13(ST.footnote), color: SC.textSecondary }} textStyle={textStyle}>
        {props.type}
      </Text>
      <Text style={{ ...ST.body, color: SC.textPrimary }} textStyle={textStyle}>
        {props.price}
      </Text>
    </div>
  );
}

// Before: three options. Booking fades the options away while the Pine Hollow photo grows into the hero, then
// the booked details and status chips settle in. The card keeps its 280px height throughout.
function Lodging(props: { copy: SkiCopy; t: number; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, t, assetUrl, textStyle } = props;
  const out = phase(t, 0, 0.35);
  const grow = phase(t, 0.08, 0.78);
  const border = phase(t, 0.3, 0.9);
  const details = phase(t, 0.55, 1, easeOut);
  const chips = phase(t, 0.62, 1, easeOut);
  const from = LODGING.photo.before;
  const to = LODGING.photo.booked;
  const rect: Rect = {
    left: lerp(from.left, to.left, grow),
    top: lerp(from.top, to.top, grow),
    width: lerp(from.width, to.width, grow),
    height: lerp(from.height, to.height, grow),
    radius: lerp(from.radius, to.radius, grow),
  };
  const row: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' };
  const aside = (x: number): CSSProperties => (out > 0 ? { transform: `translateX(${x * out}px)` } : {});
  return (
    <div
      data-ski="lodging"
      style={{
        ...card,
        position: 'relative',
        height: LODGING.height,
        borderRadius: LODGING.radius,
        border: `1px solid ${mixColor(SC.divider, SC.bookedBorder, border)}`,
      }}
    >
      {out < 1 ? (
        <div
          data-ski="lodging-options"
          style={{
            position: 'absolute',
            left: LODGING.paddingX,
            top: LODGING.before.paddingY,
            width: LODGING.innerWidth,
            display: 'flex',
            flexDirection: 'column',
            gap: LODGING.before.gap,
            ...fade(1 - out),
          }}
        >
          <div style={{ ...row, gap: 8 }}>
            <Text style={{ ...ST.lodging, color: SC.textPrimary }} textStyle={textStyle}>
              {copy.lodgingTitle}
            </Text>
            <Pill label={copy.optionsCount} bg={SC.neutralChip} color={SC.chipText} text={footnote13(ST.footnoteSemibold)} textStyle={textStyle} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: LODGING.before.optionsGap, width: '100%' }}>
            <Option name={copy.option1Name} type={copy.option1Type} price={copy.option1Price} textStyle={textStyle} />
            <Option name={copy.option2Name} type={copy.option2Type} price={copy.option2Price} photo={assetUrl(SKI_ASSETS.summitLodge)} textStyle={textStyle} style={aside(8)} />
            <Option name={copy.option3Name} type={copy.option3Type} price={copy.option3Price} photo={assetUrl(SKI_ASSETS.cedarPass)} textStyle={textStyle} style={aside(16)} />
          </div>
          <Text style={{ ...footnote13(ST.footnote), color: SC.textSecondary }} textStyle={textStyle}>
            {copy.nightTotals}
          </Text>
        </div>
      ) : null}
      <Photo src={assetUrl(SKI_ASSETS.pineHollow)} rect={rect} />
      {details > 0 ? (
        <div
          data-ski="lodging-booked"
          style={{
            position: 'absolute',
            left: LODGING.paddingX,
            top: to.top + to.height + LODGING.booked.gap,
            width: LODGING.innerWidth,
            display: 'flex',
            flexDirection: 'column',
            gap: LODGING.booked.gap,
            ...fade(details),
            ...(details < 1 ? { transform: `translateY(${8 * (1 - details)}px)` } : {}),
          }}
        >
          <Text style={{ ...ST.cabin, position: 'relative', top: CABIN_BASELINE_SHIFT, color: SC.textPrimary }} textStyle={textStyle}>
            {copy.bookedName}
          </Text>
          <div style={row}>
            <Text style={{ ...ST.subhead, color: SC.textSecondary }} textStyle={textStyle}>
              {copy.bookedTotal}
            </Text>
            <Text style={{ ...ST.lodging, color: SC.textPrimary }} textStyle={textStyle}>
              {copy.bookedEach}
            </Text>
          </div>
          <div style={{ height: 1, width: '100%', background: SC.divider, flexShrink: 0 }} />
          <div style={row}>
            <Text style={{ ...footnote13(ST.footnote), color: SC.textSecondary }} textStyle={textStyle}>
              {copy.location}
            </Text>
            <Text style={{ ...footnote13(ST.footnoteMedium), color: SC.textSecondary }} textStyle={textStyle}>
              {copy.confirmation}
            </Text>
          </div>
        </div>
      ) : null}
      {chips > 0 ? (
        <div
          data-ski="lodging-status"
          style={{
            position: 'absolute',
            left: LODGING.status.left,
            top: LODGING.status.top,
            width: LODGING.status.width,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            ...fade(chips),
          }}
        >
          <Pill
            label={copy.booked}
            bg={SC.booked.bg}
            color={SC.booked.text}
            text={ST.body}
            paddingY={LODGING.bookedChip.paddingY}
            textStyle={textStyle}
            style={chips < 1 ? { transform: `scale(${lerp(0.85, 1, springPop(chips))})`, transformOrigin: 'left center' } : undefined}
          />
          <Pill
            label={copy.countdown}
            bg={SC.countdown.bg}
            color={SC.countdown.text}
            text={footnote13(ST.footnoteSemibold)}
            textStyle={textStyle}
            style={chips < 1 ? { transform: `scale(${lerp(0.85, 1, springPop(chips))})`, transformOrigin: 'right center' } : undefined}
          />
        </div>
      ) : null}
    </div>
  );
}

function Day(props: { id: string; label: string; icon: string; lines: string[]; empty: string; t: number; textStyle: TextStyle }): JSX.Element {
  const { t, textStyle } = props;
  const c = ITINERARY.card;
  const fill = phase(t, 0, 0.6);
  const dash = 1 - phase(t, 0, 0.4);
  const lines = phase(t, 0.3, 1, easeOut);
  return (
    <div
      data-ski={props.id}
      style={{
        position: 'relative',
        flex: '1 0 0',
        minWidth: 1,
        height: c.height,
        boxSizing: 'border-box',
        border: `1px solid ${SC.divider}`,
        borderRadius: c.radius,
        background: mixColor(SC.dayBefore, SC.card, fill),
        overflow: 'hidden',
        padding: `${c.paddingTop}px ${c.paddingX}px 0`,
        display: 'flex',
        flexDirection: 'column',
        gap: c.gap,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: ITINERARY.dayGap, width: '100%' }}>
        <ReadyImage
          src={props.icon}
          style={{ display: 'block', width: ITINERARY.icon, height: ITINERARY.icon, flexShrink: 0, opacity: lerp(ITINERARY.iconEmptyOpacity, 1, fill) }}
        />
        <Text style={{ ...footnote13(ST.dayLabel), color: SC.dayLabel }} textStyle={textStyle}>
          {props.label}
        </Text>
      </div>
      <div style={{ position: 'relative', width: '100%' }}>
        {dash > 0 ? (
          <Text style={{ ...ST.dayEmpty, color: SC.dayEmpty, ...(lines > 0 ? { position: 'absolute', left: 0, top: 0 } : {}), ...fade(dash) }} textStyle={textStyle}>
            {props.empty}
          </Text>
        ) : null}
        {lines > 0 ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: c.gap,
              width: '100%',
              ...fade(lines),
              ...(lines < 1 ? { transform: `translateY(${6 * (1 - lines)}px)` } : {}),
            }}
          >
            {props.lines.map((line, i) => (
              <Text key={i} style={{ ...ST.dayLine, color: SC.textPrimary, whiteSpace: 'normal', overflowWrap: 'break-word', width: '100%' }} textStyle={textStyle}>
                {line}
              </Text>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Itinerary(props: { copy: SkiCopy; p: SkiProgress; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, p, assetUrl, textStyle } = props;
  const lines = (plan: string) => plan.split('\n').filter((line) => line.trim() !== '');
  const car = assetUrl(SKI_ASSETS.car);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.itineraryTitle} textStyle={textStyle} />
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: ITINERARY.gap, width: '100%', borderRadius: ITINERARY.radius, overflow: 'hidden' }}>
        <Day id="day1" label={copy.day1} icon={car} lines={lines(copy.day1Plan)} empty={copy.dayEmpty} t={p.day1} textStyle={textStyle} />
        <Day id="day2" label={copy.day2} icon={assetUrl(SKI_ASSETS.snow)} lines={lines(copy.day2Plan)} empty={copy.dayEmpty} t={p.day2} textStyle={textStyle} />
        <Day id="day3" label={copy.day3} icon={car} lines={lines(copy.day3Plan)} empty={copy.dayEmpty} t={p.day3} textStyle={textStyle} />
      </div>
    </div>
  );
}

function LiftPasses(props: { copy: SkiCopy; textStyle: TextStyle }): JSX.Element {
  const { copy, textStyle } = props;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.liftTitle} textStyle={textStyle} />
      <div data-ski="lift" style={{ ...card, borderRadius: LIFT.radius, padding: `${LIFT.paddingY}px ${LIFT.paddingX}px` }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
          <Text style={{ ...ST.subheadSemibold, color: SC.textPrimary }} textStyle={textStyle}>
            {copy.liftPass}
          </Text>
          <Text style={{ ...ST.subheadSemibold, color: SC.textPrimary }} textStyle={textStyle}>
            {copy.liftPrice}
          </Text>
        </div>
      </div>
    </div>
  );
}

function Checkbox(props: { t: number }): JSX.Element {
  const on = phase(props.t, 0, 0.5, easeOut);
  const draw = phase(props.t, 0.2, 0.75);
  return (
    <div style={{ position: 'relative', width: PACKING.checkbox, height: PACKING.checkbox, flexShrink: 0 }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: 20, background: SC.checkboxEmpty }} />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 20,
            background: SC.checkboxChecked,
            overflow: 'hidden',
            ...fade(on),
            transform: on < 1 ? `scale(${lerp(0.7, 1, springPop(on))})` : undefined,
          }}
        >
          <DrawnCheck icon={CHECKS.checkbox} size={PACKING.checkIcon} t={draw} style={{ position: 'absolute', left: 4, top: 4 }} />
        </div>
      ) : null}
    </div>
  );
}

function PackingList(props: { copy: SkiCopy; t: number; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, t, assetUrl, textStyle } = props;
  const tint = phase(t, 0.1, 0.7);
  const slide = phase(t, 0.2, 1);
  const row: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: PACKING.gap,
    padding: `${PACKING.paddingY}px ${PACKING.paddingX}px`,
    width: '100%',
    boxSizing: 'border-box',
  };
  const label = (text: string) => (
    <div style={{ flex: '1 0 0', minWidth: 1, overflow: 'hidden' }}>
      <Text style={{ ...ST.subheadMedium, color: SC.textPrimary }} textStyle={textStyle}>
        {text}
      </Text>
    </div>
  );
  const slot: CSSProperties = { position: 'relative', width: PACKING.slot.width, height: PACKING.slot.height, flexShrink: 0 };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.packingTitle} textStyle={textStyle} />
      <div data-ski="packing" style={{ ...card, borderRadius: PACKING.radius, display: 'flex', flexDirection: 'column' }}>
        <div data-ski="item1" style={{ ...row, background: tint > 0 ? mixColor(SC.card, SC.packedRow, tint) : undefined }}>
          <Checkbox t={t} />
          {label(copy.item1)}
          <div style={slot}>
            <Initial
              initial={copy.memberA}
              colors={SC.memberA}
              big
              textStyle={textStyle}
              style={{ position: 'absolute', top: 0, left: lerp(PACKING.owner.before, PACKING.owner.packed, slide) }}
            />
          </div>
        </div>
        <div style={{ height: 1, width: '100%', background: SC.divider, flexShrink: 0 }} />
        <div data-ski="item2" style={row}>
          <Checkbox t={0} />
          {label(copy.item2)}
          <div style={slot}>
            <Initial
              initial={copy.memberB}
              colors={SC.memberB}
              textStyle={textStyle}
              style={{ position: 'absolute', left: PACKING.other.left, top: PACKING.other.top }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// Figma 39:2398 → 39:2424 → 39:2450 at 393x852 logical px, as one deterministic payoff.
export function SkiWeekendSpace(props: SkiWeekendSpaceProps): JSX.Element {
  const { locale, assetUrl } = props;
  const copy = skiCopy(props.project, locale, props.beatId);
  const p = props.animate === false ? SKI_STATE_PROGRESS[props.state ?? 'packing'] : skiWeekendProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="ski-weekend"
      style={{
        position: 'relative',
        width: SKI_SCREEN.width,
        height: SKI_SCREEN.height,
        overflow: 'hidden',
        borderRadius: SKI_SCREEN.radius,
        background: SC.background,
        color: SC.textPrimary,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        // Keep 'auto' (matching Composition.tsx): 'antialiased' inside Phone3D's matrix3d layer
        // makes Chromium's Skia GPU compositor toggle macOS CoreText stroke weight between frames.
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <SpaceNavBar assetUrl={assetUrl} labels={{ menu: copy.menu, more: copy.more, avatar: copy.avatar }} />
      <div
        style={{
          position: 'relative',
          marginTop: NAV_HEIGHT,
          width: SKI_SCREEN.width,
          height: SKI_SCREEN.height - NAV_HEIGHT,
          boxSizing: 'border-box',
          padding: `0 ${CONTENT.paddingX}px`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: CONTENT.gap,
          overflow: 'hidden',
        }}
      >
        <Heading copy={copy} assetUrl={assetUrl} textStyle={textStyle} />
        <Lodging copy={copy} t={p.book} assetUrl={assetUrl} textStyle={textStyle} />
        <Itinerary copy={copy} p={p} assetUrl={assetUrl} textStyle={textStyle} />
        <LiftPasses copy={copy} textStyle={textStyle} />
        <PackingList copy={copy} t={p.pack} assetUrl={assetUrl} textStyle={textStyle} />
      </div>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: HOME_INDICATOR.x,
          top: HOME_INDICATOR.y,
          width: HOME_INDICATOR.width,
          height: HOME_INDICATOR.height,
          borderRadius: HOME_INDICATOR.radius,
          background: SC.homeIndicator,
          transform: `translateX(${HOME_INDICATOR.shiftX}px)`,
        }}
      />
      {props.showPlaceholderLabel && props.placeholderReason ? (
        <div
          data-space-placeholder=""
          lang="en"
          style={{ position: 'absolute', left: 24, right: 24, bottom: 34, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}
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
