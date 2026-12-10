import type { CSSProperties, JSX } from 'react';
import { EASINGS } from '../../../engine/easing';
import { isCJKLocale } from '../../../engine/locale';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import { type AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import { FH_ASSETS } from '../familyHub/tokens';
import { CHECKS, DrawnCheck, enterStyle, exitStyle, springPop, type CheckIcon } from '../motion';
import { HOME_INDICATOR, SKI_ASSETS, SKI_SCREEN } from '../skiWeekend/tokens';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import {
  AlpineBannerArt,
  AlpineSunIcon,
  CONFETTI_STATIC_BOOKED_SEC,
  ConfettiBurst,
  MiniCheckIcon,
  MountainPeakIcon,
  SkiPassIcon,
  SnowflakeIcon,
} from './artwork';
import { skiLiftCopy, type SkiLiftCopy } from './copy';
import {
  SKI_LIFT_STATE_PROGRESS,
  confettiElapsedSeconds,
  phase,
  skiLiftTicketsProgress,
  tapDepth,
  type SkiLiftProgress,
  type SkiLiftState,
} from './timeline';

export interface SkiLiftTicketsSpaceProps {
  frame: Frame; // space clock
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes `space:<beatId>:<key>` copy overrides
  animate?: boolean; // default true; false shows `state` at every frame
  state?: SkiLiftState; // static state when animate is false (default 'space')
  placeholderReason?: string;
}

type TextStyle = CSSProperties;

// Restrained Alpine Editorial palette (Zig modular color-blocking + Backpocket obsidian contrast).
const PALETTE = {
  paper: '#F5F6F4',
  surface: '#FFFFFF',
  obsidian: '#111318',
  ink: '#111318',
  inkSecondary: '#586070',
  inkMuted: '#7B8393',
  skyBannerTop: '#E2F1FF',
  skyBannerBot: '#B2DCFF',
  skyInk: '#0A2E5C',
  skySubInk: '#254C7E',
  skyTile: '#E6F2FF',
  skyTileInk: '#0A336B',
  cobalt: '#0057FF',
  cobaltPressed: '#0042CC',
  emerald: '#12A656',
  emeraldBright: '#1AD171',
  emeraldSoft: '#DCF7E8',
  emeraldInk: '#0A3E22',
  emeraldDarkInk: '#042412',
  memberA: { bg: '#FFE09A', text: '#5C3800' },
  memberB: { bg: '#FFD3BE', text: '#7C260B' },
} as const;

// Smooth 2D vertical scroll distance so Phase 2 lifts the full-bleed alpine banner completely behind
// Dynamic Island (zero peek sliver) and locks Obsidian Lift Passes + 3-Column Bento Itinerary at y = 58..432.
export const SCROLL_DISTANCE_PX = 192;
const SAFE_TOP_PX = 58;
// Balanced top offset for ConfirmPhase (no floating status pill bar) so the hero card centers cleanly in 16:9.
const CONFIRM_TOP_PX = SAFE_TOP_PX + 28;
const GUTTER_PX = 16;

const WHITE_CHECK: CheckIcon = { ...CHECKS.assigned, fill: '#FFFFFF' };
const DARK_EMERALD_CHECK: CheckIcon = { ...CHECKS.assigned, fill: PALETTE.emeraldDarkInk };

const easeOut = EASINGS.easeOutCubic;
const OPSZ_DISPLAY: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

/** Strips trailing static checkmark glyphs when an animated DrawnCheck renders next to the label. */
function stripTrailingCheck(label: string): string {
  return label.replace(/\s*[✓✔]\s*$/, '').trim();
}

/** Splits localized price strings ("$349 each", "1人 $349", "349 $ p. P.") into big tabular numeral + unit caption. */
function splitPrice(raw: string): { amount: string; unit: string } {
  const match = /(\$\d[\d,.]*|\d[\d,.]*\s*\$)/.exec(raw);
  if (!match) return { amount: raw, unit: '' };
  const amount = match[0].trim();
  const unit = raw.replace(match[0], '').trim();
  return { amount, unit };
}

/** Splits localized day chips ("Fri 15", "15(金)", "Fr 15") into crisp weekday eyebrow + oversized numeral. */
function splitDayChip(chip: string, fallbackWeekday: string): { weekday: string; dateNum: string } {
  const numMatch = /(\d+)/.exec(chip);
  const dateNum = numMatch ? numMatch[1]! : '';
  const weekday = chip.replace(/\d+/g, '').replace(/[()（）]/g, '').trim() || fallbackWeekday;
  return { weekday, dateNum };
}

function EditorialText(props: {
  style: CSSProperties;
  children: string;
  textStyle: TextStyle;
  wrap?: boolean;
}): JSX.Element {
  return (
    <p
      style={{
        margin: 0,
        whiteSpace: props.wrap ? 'normal' : 'nowrap',
        ...props.style,
        ...props.textStyle,
      }}
    >
      {props.children}
    </p>
  );
}

function AvatarChip(props: {
  initial: string;
  colors: { bg: string; text: string };
  size: number;
  ringColor: string;
  textStyle: TextStyle;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <div
      style={{
        width: props.size,
        height: props.size,
        borderRadius: 9999,
        background: props.colors.bg,
        boxShadow: `0 0 0 2px ${props.ringColor}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <EditorialText
        style={{
          fontSize: Math.round(props.size * 0.44),
          lineHeight: 1,
          fontWeight: 700,
          color: props.colors.text,
          textAlign: 'center',
        }}
        textStyle={props.textStyle}
      >
        {props.initial}
      </EditorialText>
    </div>
  );
}

function MuseFaceCircle(props: { src: string; size: number; ringColor?: string; style?: CSSProperties }): JSX.Element {
  const s = props.size;
  return (
    <div
      style={{
        position: 'relative',
        width: s,
        height: s,
        borderRadius: 9999,
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: props.ringColor ? `0 0 0 1.5px ${props.ringColor}` : undefined,
        ...props.style,
      }}
    >
      <ReadyImage
        src={props.src}
        style={{
          position: 'absolute',
          left: -0.245 * s,
          top: 0,
          width: s * 1.5,
          height: s * 1.5,
          maxWidth: 'none',
          objectFit: 'cover',
          display: 'block',
        }}
      />
    </div>
  );
}

function MuseCluster(props: {
  assetUrl: AssetUrl;
  size?: number;
  ringColor: string;
  label: string;
}): JSX.Element {
  const s = props.size ?? 22;
  return (
    <div role="img" aria-label={props.label} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
      <MuseFaceCircle src={props.assetUrl(FH_ASSETS.museJollybot)} size={s} style={{ marginRight: -6 }} />
      <MuseFaceCircle src={props.assetUrl(SKI_ASSETS.musePenguin)} size={s} ringColor={props.ringColor} />
    </div>
  );
}

// Phase 1 (f0..f44): Stylized Human-in-the-Loop Confirmation ("Confirm & book" -> "Booked ✓").
// Entire hero composition sits inside y = 86..477 logical px for balanced 16:9 locked framing.
function ConfirmPhase(props: {
  copy: SkiLiftCopy;
  p: SkiLiftProgress;
  assetUrl: AssetUrl;
  textStyle: TextStyle;
  cjk: boolean;
  exitT: number;
}): JSX.Element {
  const { copy, p, assetUrl, textStyle, cjk, exitT } = props;
  const tapD = tapDepth(p.tap);
  const confirmEased = phase(p.confirm, 0, 1);
  const confirmOut = phase(p.confirm, 0, 0.38);
  const bookedIn = phase(p.confirm, 0.24, 0.96, easeOut);
  const checkDraw = phase(p.confirm, 0.32, 0.94, easeOut);
  const bookedPop = phase(p.confirm, 0.24, 0.84);
  const noteIn = phase(p.confirm, 0.5, 1, easeOut);

  const ctaBaseBg = mixColor(PALETTE.cobalt, PALETTE.cobaltPressed, tapD);
  const ctaBg = mixColor(ctaBaseBg, PALETTE.emerald, confirmEased);
  const ctaScale = tapD > 0 ? 1 - 0.048 * tapD : 1;

  const bannerTop = mixColor(PALETTE.skyBannerTop, '#D8F5E7', confirmEased * 0.48);
  const bannerBot = mixColor(PALETTE.skyBannerBot, '#B5EED2', confirmEased * 0.42);
  const priceParts = splitPrice(copy.price);

  const dayItems = [
    { ...splitDayChip(copy.dayChip1, copy.day1), icon: 'mountain' as const, t: phase(p.confirm, 0.08, 0.72, easeOut) },
    { ...splitDayChip(copy.dayChip2, copy.day2), icon: 'snow' as const, t: phase(p.confirm, 0.18, 0.84, easeOut) },
    { ...splitDayChip(copy.dayChip3, copy.day3), icon: 'sun' as const, t: phase(p.confirm, 0.28, 0.96, easeOut) },
  ];

  return (
    <div
      data-ski-lift="confirm-phase"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: CONFIRM_TOP_PX,
        padding: `0 ${GUTTER_PX}px`,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 11,
        opacity: exitT > 0 ? 1 - exitT : 1,
        transform: exitT > 0 ? `translateY(${-14 * exitT}px) scale(${1 - 0.025 * exitT})` : undefined,
        transformOrigin: 'center top',
      }}
    >
      {/* Hero Color-Blocked Confirmation Card (y = 86..438) */}
      <div
        data-ski-lift="confirm-card"
        style={{
          width: '100%',
          borderRadius: 28,
          background: PALETTE.surface,
          boxShadow: '0 16px 38px rgba(17, 19, 24, 0.08), 0 2px 6px rgba(17, 19, 24, 0.04)',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {/* Top Glacial Alpine Visual Banner */}
        <div
          style={{
            position: 'relative',
            height: 136,
            padding: '15px 18px 15px',
            boxSizing: 'border-box',
            background: `linear-gradient(150deg, ${bannerTop} 0%, ${bannerBot} 100%)`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden',
          }}
        >
          <AlpineBannerArt confirmT={confirmEased} />

          {/* Top eyebrow pill inside banner */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 9999,
                background: 'rgba(255, 255, 255, 0.84)',
              }}
            >
              <SkiPassIcon size={13} color={mixColor(PALETTE.cobalt, PALETTE.emerald, confirmEased)} />
              <EditorialText
                style={{ fontSize: 11.5, lineHeight: '14px', fontWeight: 600, color: PALETTE.skyInk }}
                textStyle={textStyle}
              >
                {copy.confirmSubtitle}
              </EditorialText>
            </div>
          </div>

          {/* Bottom display title + oversized tabular price */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <EditorialText
              wrap
              style={{
                fontSize: cjk ? 21 : 25,
                lineHeight: cjk ? '26px' : '27px',
                fontWeight: 700,
                letterSpacing: cjk ? '-0.02em' : '-0.035em',
                color: PALETTE.obsidian,
                maxWidth: 215,
                ...OPSZ_DISPLAY,
              }}
              textStyle={textStyle}
            >
              {copy.confirmTitle}
            </EditorialText>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
              <EditorialText
                style={{
                  fontSize: 33,
                  lineHeight: '32px',
                  fontWeight: 700,
                  letterSpacing: '-0.045em',
                  fontVariantNumeric: 'tabular-nums',
                  color: PALETTE.obsidian,
                  ...OPSZ_DISPLAY,
                }}
                textStyle={textStyle}
              >
                {priceParts.amount}
              </EditorialText>
              {priceParts.unit ? (
                <EditorialText
                  style={{
                    fontSize: 11.5,
                    lineHeight: '14px',
                    fontWeight: 600,
                    color: PALETTE.skySubInk,
                    marginTop: 2,
                  }}
                  textStyle={textStyle}
                >
                  {priceParts.unit}
                </EditorialText>
              ) : null}
            </div>
          </div>
        </div>

        {/* Lower white modular card body */}
        <div style={{ padding: '14px 16px 16px', display: 'flex', flexDirection: 'column', gap: 13 }}>
          {/* 3 Bold Graphic Day Tiles */}
          <div data-ski-lift="day-chips" style={{ display: 'flex', gap: 8, width: '100%' }}>
            {dayItems.map((tile, idx) => {
              const tileBg = mixColor(PALETTE.skyTile, PALETTE.emeraldSoft, tile.t);
              const tileInk = mixColor(PALETTE.skyTileInk, PALETTE.emeraldInk, tile.t);
              const tileAccent = mixColor(PALETTE.cobalt, PALETTE.emerald, tile.t);
              const popScale = tile.t > 0 && tile.t < 1 ? lerp(0.96, 1, springPop(tile.t)) : 1;
              return (
                <div
                  key={idx}
                  style={{
                    flex: '1 0 0',
                    height: 80,
                    borderRadius: 18,
                    background: tileBg,
                    padding: '10px 11px 10px',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    transform: popScale !== 1 ? `scale(${popScale})` : undefined,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <EditorialText
                      style={{
                        fontSize: 11,
                        lineHeight: '13px',
                        fontWeight: 700,
                        letterSpacing: cjk ? '0.02em' : '0.08em',
                        textTransform: 'uppercase',
                        color: tileAccent,
                      }}
                      textStyle={textStyle}
                    >
                      {tile.weekday}
                    </EditorialText>
                    {tile.t > 0.55 ? (
                      <div
                        style={{
                          width: 17,
                          height: 17,
                          borderRadius: 9999,
                          background: PALETTE.emerald,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <MiniCheckIcon size={10} color="#FFFFFF" />
                      </div>
                    ) : tile.icon === 'mountain' ? (
                      <MountainPeakIcon size={15} color={tileAccent} />
                    ) : tile.icon === 'snow' ? (
                      <SnowflakeIcon size={15} color={tileAccent} />
                    ) : (
                      <AlpineSunIcon size={15} color={tileAccent} />
                    )}
                  </div>
                  <EditorialText
                    style={{
                      fontSize: 28,
                      lineHeight: '28px',
                      fontWeight: 700,
                      letterSpacing: '-0.04em',
                      fontVariantNumeric: 'tabular-nums',
                      color: tileInk,
                      ...OPSZ_DISPLAY,
                    }}
                    textStyle={textStyle}
                  >
                    {tile.dateNum}
                  </EditorialText>
                </div>
              );
            })}
          </div>

          {/* Traveler + Pass summary row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '0 2px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <AvatarChip
                  initial={copy.memberA}
                  colors={PALETTE.memberA}
                  size={28}
                  ringColor={PALETTE.surface}
                  textStyle={textStyle}
                  style={{ marginRight: -7 }}
                />
                <AvatarChip
                  initial={copy.memberB}
                  colors={PALETTE.memberB}
                  size={28}
                  ringColor={PALETTE.surface}
                  textStyle={textStyle}
                />
              </div>
              <EditorialText
                style={{ fontSize: 15, lineHeight: '19px', fontWeight: 600, color: PALETTE.ink }}
                textStyle={textStyle}
              >
                {copy.travelers}
              </EditorialText>
            </div>
            <EditorialText
              style={{
                fontSize: 12.5,
                lineHeight: '16px',
                fontWeight: 500,
                color: PALETTE.inkSecondary,
                fontVariantNumeric: 'tabular-nums',
              }}
              textStyle={textStyle}
            >
              {copy.passSummary}
            </EditorialText>
          </div>

          {/* Full-width 52px Pill CTA */}
          <div style={{ position: 'relative', width: '100%' }}>
            <div
              data-ski-lift="cta"
              style={{
                position: 'relative',
                width: '100%',
                height: 52,
                borderRadius: 9999,
                background: ctaBg,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                boxShadow:
                  tapD > 0
                    ? `0 0 0 ${6 * tapD}px rgba(0, 87, 255, 0.26), 0 4px 12px rgba(0, 66, 204, 0.26)`
                    : confirmEased > 0.2
                      ? `0 8px 20px rgba(18, 166, 86, ${(0.28 * confirmEased).toFixed(2)})`
                      : '0 8px 20px rgba(0, 87, 255, 0.24)',
                transform: ctaScale !== 1 ? `scale(${ctaScale})` : undefined,
              }}
            >
              {confirmOut < 1 ? (
                <div
                  data-ski-lift="cta-confirm"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    ...exitStyle(confirmOut),
                  }}
                >
                  <EditorialText
                    style={{
                      fontSize: 17,
                      lineHeight: '21px',
                      fontWeight: 600,
                      letterSpacing: '-0.015em',
                      color: '#FFFFFF',
                    }}
                    textStyle={textStyle}
                  >
                    {copy.ctaConfirm}
                  </EditorialText>
                </div>
              ) : null}
              {bookedIn > 0 ? (
                <div
                  data-ski-lift="cta-booked"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    opacity: bookedIn,
                    transform: bookedPop < 1 ? `scale(${lerp(0.84, 1, springPop(bookedPop))})` : undefined,
                  }}
                >
                  <DrawnCheck icon={WHITE_CHECK} size={20} t={checkDraw} />
                  <EditorialText
                    style={{
                      fontSize: 17,
                      lineHeight: '21px',
                      fontWeight: 700,
                      letterSpacing: '-0.015em',
                      color: '#FFFFFF',
                    }}
                    textStyle={textStyle}
                  >
                    {stripTrailingCheck(copy.ctaBooked)}
                  </EditorialText>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation status pill right beneath hero card (y = 449..477) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 28 }}>
        {noteIn > 0 ? (
          <div
            data-ski-lift="booked-note"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 14px',
              borderRadius: 9999,
              background: PALETTE.emeraldSoft,
              ...enterStyle(noteIn),
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 9999, background: PALETTE.emerald, flexShrink: 0 }} />
            <EditorialText
              style={{ fontSize: 12.5, lineHeight: '16px', fontWeight: 600, color: PALETTE.emeraldInk }}
              textStyle={textStyle}
            >
              {copy.bookedNote}
            </EditorialText>
          </div>
        ) : (
          <EditorialText
            style={{ fontSize: 12, lineHeight: '16px', fontWeight: 500, color: PALETTE.inkSecondary }}
            textStyle={textStyle}
          >
            {copy.policyNote}
          </EditorialText>
        )}
      </div>

      {/* Grounded lower bento preview below y = 496 for 9:16 and full-phone views */}
      <div
        style={{
          marginTop: 8,
          borderRadius: 22,
          background: PALETTE.surface,
          padding: '12px 13px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          boxShadow: '0 4px 16px rgba(17, 19, 24, 0.04)',
          opacity: 0.9,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
          <div style={{ position: 'relative', width: 46, height: 46, borderRadius: 14, overflow: 'hidden', flexShrink: 0 }}>
            <ReadyImage
              src={assetUrl(SKI_ASSETS.pineHollow)}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <EditorialText style={{ fontSize: 14.5, lineHeight: '18px', fontWeight: 700, color: PALETTE.ink }} textStyle={textStyle}>
              {copy.title}
            </EditorialText>
            <EditorialText style={{ fontSize: 12, lineHeight: '16px', fontWeight: 500, color: PALETTE.inkSecondary }} textStyle={textStyle}>
              {copy.cabinSummaryTitle}
            </EditorialText>
          </div>
        </div>
        <div
          style={{
            padding: '5px 10px',
            borderRadius: 9999,
            background: PALETTE.emeraldSoft,
            flexShrink: 0,
          }}
        >
          <EditorialText style={{ fontSize: 11.5, lineHeight: '14px', fontWeight: 600, color: PALETTE.emeraldInk }} textStyle={textStyle}>
            {copy.cabinSummaryMeta}
          </EditorialText>
        </div>
      </div>
    </div>
  );
}

// Phase 2 (f44..f92): Editorial Bento-Grid "Ski weekend" Shared Space.
// Opens on Full-Bleed Alpine Photo Hero Banner, then scrolls 184px upward (2D translateY only) so the
// Obsidian Lift Passes Hero Card + 3-Column Color-Blocked Bento Itinerary command y = 66..440 in 16:9!
function SpacePhase(props: {
  copy: SkiLiftCopy;
  p: SkiLiftProgress;
  assetUrl: AssetUrl;
  textStyle: TextStyle;
  cjk: boolean;
  enterT: number;
}): JSX.Element {
  const { copy, p, assetUrl, textStyle, cjk, enterT } = props;
  const scrollEased = EASINGS.easeInOutCubic(p.scroll);
  const scrollY = Math.round(SCROLL_DISTANCE_PX * scrollEased * 100) / 100;

  const dayT = [
    phase(p.daysHighlight, 0, 0.56, easeOut),
    phase(p.daysHighlight, 0.22, 0.78, easeOut),
    phase(p.daysHighlight, 0.44, 1, easeOut),
  ] as const;

  const liftGlow = phase(p.liftBadge, 0, 0.7, easeOut);
  const liftBadgeIn = phase(p.liftBadge, 0.1, 0.82, easeOut);
  const liftBadgePop = phase(p.liftBadge, 0.1, 0.78);
  const liftCheckDraw = phase(p.liftBadge, 0.28, 1, easeOut);

  const priceParts = splitPrice(copy.liftPrice);
  const dayChipParts = [
    splitDayChip(copy.dayChip1, copy.day1),
    splitDayChip(copy.dayChip2, copy.day2),
    splitDayChip(copy.dayChip3, copy.day3),
  ] as const;

  const splitLines = (plan: string) => plan.split('\n').filter((line) => line.trim() !== '');
  const bentoDays = [
    {
      id: 'day1',
      weekday: dayChipParts[0].weekday,
      dateNum: dayChipParts[0].dateNum || '15',
      lines: splitLines(copy.day1Plan),
      accent: PALETTE.cobalt,
      icon: 'mountain' as const,
      t: dayT[0],
    },
    {
      id: 'day2',
      weekday: dayChipParts[1].weekday,
      dateNum: dayChipParts[1].dateNum || '16',
      lines: splitLines(copy.day2Plan),
      accent: PALETTE.cobalt,
      icon: 'snow' as const,
      t: dayT[1],
    },
    {
      id: 'day3',
      weekday: dayChipParts[2].weekday,
      dateNum: dayChipParts[2].dateNum || '17',
      lines: splitLines(copy.day3Plan),
      accent: PALETTE.cobalt,
      icon: 'sun' as const,
      t: dayT[2],
    },
  ];

  const obsidianDayPills = [copy.day1, copy.day2, copy.day3];

  return (
    <div
      data-ski-lift="space-phase"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        opacity: enterT,
        transform: enterT < 1 ? `translateY(${16 * (1 - enterT)}px)` : undefined,
      }}
    >
      <div
        data-ski-lift="space-scroll"
        style={{
          position: 'relative',
          paddingTop: SAFE_TOP_PX,
          paddingLeft: GUTTER_PX,
          paddingRight: GUTTER_PX,
          width: SKI_SCREEN.width,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          transform: scrollY > 0 ? `translateY(${-scrollY}px)` : undefined,
        }}
      >
        {/* 1. Full-Bleed Photographic Alpine Hero Banner (height 180px -> y = 58..238 pre-scroll) */}
        <div
          data-ski-lift="hero-banner"
          style={{
            position: 'relative',
            width: '100%',
            height: 180,
            borderRadius: 26,
            overflow: 'hidden',
            boxShadow: '0 14px 32px rgba(17, 19, 24, 0.14)',
            flexShrink: 0,
          }}
        >
          <ReadyImage
            src={assetUrl(SKI_ASSETS.pineHollow)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: '50% 44%',
              display: 'block',
            }}
          />
          {/* Rich editorial dark alpine gradient scrim */}
          <div
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(180deg, rgba(10, 16, 28, 0.34) 0%, rgba(10, 16, 28, 0.10) 38%, rgba(10, 16, 28, 0.78) 100%)',
            }}
          />
          {/* Content overlay */}
          <div
            style={{
              position: 'relative',
              height: '100%',
              padding: '12px 14px 15px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            {/* Top pills: Muses connected + Jan 15–17 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 28,
                  padding: '0 10px 0 4px',
                  borderRadius: 9999,
                  background: 'rgba(17, 19, 24, 0.56)',
                  border: '1px solid rgba(255, 255, 255, 0.18)',
                  boxSizing: 'border-box',
                }}
              >
                <MuseCluster assetUrl={assetUrl} size={20} ringColor="rgba(17, 19, 24, 0.7)" label={copy.avatar} />
                <EditorialText style={{ fontSize: 11.5, lineHeight: '14px', fontWeight: 600, color: '#FFFFFF' }} textStyle={textStyle}>
                  {copy.musesConnected}
                </EditorialText>
              </div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: 28,
                  padding: '0 11px',
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.92)',
                }}
              >
                <EditorialText
                  style={{
                    fontSize: 12,
                    lineHeight: '14px',
                    fontWeight: 700,
                    color: PALETTE.obsidian,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  textStyle={textStyle}
                >
                  {copy.dates}
                </EditorialText>
              </div>
            </div>

            {/* Bottom-left editorial lockup (leaves snowy A-frame cabin unobstructed on center/right) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }}>
              <EditorialText
                style={{
                  fontSize: cjk ? 26 : 30,
                  lineHeight: '31px',
                  fontWeight: 700,
                  letterSpacing: '-0.035em',
                  color: '#FFFFFF',
                  textShadow: '0 2px 14px rgba(0, 0, 0, 0.34)',
                  ...OPSZ_DISPLAY,
                }}
                textStyle={textStyle}
              >
                {copy.title}
              </EditorialText>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <AvatarChip
                    initial={copy.memberA}
                    colors={PALETTE.memberA}
                    size={22}
                    ringColor="rgba(255, 255, 255, 0.92)"
                    textStyle={textStyle}
                    style={{ marginRight: -6 }}
                  />
                  <AvatarChip
                    initial={copy.memberB}
                    colors={PALETTE.memberB}
                    size={22}
                    ringColor="rgba(255, 255, 255, 0.92)"
                    textStyle={textStyle}
                  />
                </div>
                <EditorialText
                  style={{ fontSize: 12.5, lineHeight: '15px', fontWeight: 600, color: 'rgba(255, 255, 255, 0.92)' }}
                  textStyle={textStyle}
                >
                  {copy.sharedWith}
                </EditorialText>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Deep Obsidian "Lift passes" Hero Card (height 172px -> y = 66..238 after 184px scroll) */}
        <div
          data-ski-lift="lift-passes"
          style={{ width: '100%', flexShrink: 0 }}
        >
          <div
            data-ski-lift="lift-card"
            style={{
              position: 'relative',
              width: '100%',
              height: 172,
              borderRadius: 24,
              background: PALETTE.obsidian,
              padding: '16px 18px 15px',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              overflow: 'hidden',
              boxShadow: '0 14px 34px rgba(17, 19, 24, 0.16)',
            }}
          >
            {/* Tight ambient glacial -> emerald corner halo so obsidian stays rich and deep */}
            <div
              aria-hidden
              style={{
                position: 'absolute',
                inset: 0,
                background: `radial-gradient(circle at 90% 10%, ${mixColor('rgba(0, 87, 255, 0.24)', 'rgba(34, 223, 126, 0.22)', liftGlow)} 0%, rgba(17, 19, 24, 0) 48%)`,
                pointerEvents: 'none',
              }}
            />

            {/* Row 1: LIFT PASSES micro-kicker + Glowing Emerald Booked pill */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <SkiPassIcon size={14} color="#8CC8FF" />
                <EditorialText
                  style={{
                    fontSize: 11.5,
                    lineHeight: '14px',
                    fontWeight: 700,
                    letterSpacing: cjk ? '0.04em' : '0.09em',
                    textTransform: 'uppercase',
                    color: '#93CCFF',
                  }}
                  textStyle={textStyle}
                >
                  {copy.liftTitle}
                </EditorialText>
              </div>
              <div
                data-ski-lift="lift-booked"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 27,
                  padding: '0 11px',
                  borderRadius: 9999,
                  background: '#22DF7E',
                  boxShadow: '0 4px 16px rgba(34, 223, 126, 0.36)',
                  flexShrink: 0,
                  opacity: liftBadgeIn,
                  transform: liftBadgePop < 1 ? `scale(${lerp(0.82, 1, springPop(liftBadgePop))})` : undefined,
                  transformOrigin: 'right center',
                }}
              >
                <DrawnCheck icon={DARK_EMERALD_CHECK} size={14.5} t={liftCheckDraw} />
                <EditorialText
                  style={{ fontSize: 12.5, lineHeight: '14px', fontWeight: 700, color: PALETTE.emeraldDarkInk }}
                  textStyle={textStyle}
                >
                  {stripTrailingCheck(copy.liftBooked)}
                </EditorialText>
              </div>
            </div>

            {/* Row 2: White display title + Glacial day pills | Right-aligned bold tabular $349 */}
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                <EditorialText
                  style={{
                    fontSize: cjk ? 21 : 23,
                    lineHeight: '26px',
                    fontWeight: 700,
                    letterSpacing: '-0.03em',
                    color: '#FFFFFF',
                    ...OPSZ_DISPLAY,
                  }}
                  textStyle={textStyle}
                >
                  {copy.liftPass}
                </EditorialText>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {obsidianDayPills.map((dayLabel, i) => (
                    <div
                      key={i}
                      style={{
                        padding: '3px 9px',
                        borderRadius: 9999,
                        background: 'rgba(130, 198, 255, 0.20)',
                        border: '1px solid rgba(155, 212, 255, 0.34)',
                      }}
                    >
                      <EditorialText
                        style={{ fontSize: 11.5, lineHeight: '13px', fontWeight: 600, color: '#DDF0FF' }}
                        textStyle={textStyle}
                      >
                        {dayLabel}
                      </EditorialText>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
                <EditorialText
                  style={{
                    fontSize: 32,
                    lineHeight: '31px',
                    fontWeight: 700,
                    letterSpacing: '-0.045em',
                    fontVariantNumeric: 'tabular-nums',
                    color: '#FFFFFF',
                    ...OPSZ_DISPLAY,
                  }}
                  textStyle={textStyle}
                >
                  {priceParts.amount}
                </EditorialText>
                {priceParts.unit ? (
                  <EditorialText
                    style={{
                      fontSize: 11,
                      lineHeight: '14px',
                      fontWeight: 600,
                      color: 'rgba(255, 255, 255, 0.58)',
                      marginTop: 2,
                    }}
                    textStyle={textStyle}
                  >
                    {priceParts.unit}
                  </EditorialText>
                ) : null}
              </div>
            </div>

            {/* Row 3: Crisp hairline + M/P avatars + You & Paul · Confirmed */}
            <div
              style={{
                position: 'relative',
                paddingTop: 10,
                borderTop: '1px solid rgba(255, 255, 255, 0.10)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <AvatarChip
                    initial={copy.memberA}
                    colors={PALETTE.memberA}
                    size={20}
                    ringColor={PALETTE.obsidian}
                    textStyle={textStyle}
                    style={{ marginRight: -5 }}
                  />
                  <AvatarChip
                    initial={copy.memberB}
                    colors={PALETTE.memberB}
                    size={20}
                    ringColor={PALETTE.obsidian}
                    textStyle={textStyle}
                  />
                </div>
                <EditorialText
                  style={{
                    fontSize: 12,
                    lineHeight: '15px',
                    fontWeight: 500,
                    color: 'rgba(255, 255, 255, 0.74)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                  textStyle={textStyle}
                >
                  {copy.liftSub}
                </EditorialText>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Graphic 3-Column Color-Blocked Bento Itinerary (height 190px -> y = 250..440 after 184px scroll) */}
        <div data-ski-lift="itinerary" style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
            <EditorialText
              style={{
                fontSize: 15,
                lineHeight: '20px',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: PALETTE.ink,
              }}
              textStyle={textStyle}
            >
              {copy.itineraryTitle}
            </EditorialText>
            <EditorialText
              style={{
                fontSize: 12,
                lineHeight: '16px',
                fontWeight: 600,
                color: PALETTE.inkSecondary,
                fontVariantNumeric: 'tabular-nums',
              }}
              textStyle={textStyle}
            >
              {copy.dates}
            </EditorialText>
          </div>

          <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, width: '100%' }}>
            {bentoDays.map((day) => {
              const badgeBg = mixColor('#F0F4F9', PALETTE.emerald, day.t);
              const badgeText = mixColor(PALETTE.inkSecondary, '#FFFFFF', day.t);
              const badgeScale = day.t > 0 && day.t < 1 ? lerp(0.88, 1, springPop(day.t)) : 1;
              return (
                <div
                  key={day.id}
                  data-ski-lift={day.id}
                  style={{
                    flex: '1 0 0',
                    minWidth: 1,
                    height: 162,
                    borderRadius: 20,
                    background: PALETTE.surface,
                    border: '1px solid rgba(17, 19, 24, 0.05)',
                    boxShadow: '0 6px 20px rgba(17, 19, 24, 0.05)',
                    padding: '12px 10px 11px',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    overflow: 'hidden',
                  }}
                >
                  {/* Top: Weekday + custom alpine SVG icon + bold oversized date numeral */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <EditorialText
                        style={{
                          fontSize: 10.5,
                          lineHeight: '13px',
                          fontWeight: 700,
                          letterSpacing: cjk ? '0.02em' : '0.08em',
                          textTransform: 'uppercase',
                          color: day.accent,
                        }}
                        textStyle={textStyle}
                      >
                        {day.weekday}
                      </EditorialText>
                      {day.icon === 'mountain' ? (
                        <MountainPeakIcon size={16} color={day.accent} />
                      ) : day.icon === 'snow' ? (
                        <SnowflakeIcon size={16} color={day.accent} />
                      ) : (
                        <AlpineSunIcon size={16} color={day.accent} />
                      )}
                    </div>
                    <EditorialText
                      style={{
                        fontSize: 28,
                        lineHeight: '30px',
                        fontWeight: 700,
                        letterSpacing: '-0.04em',
                        fontVariantNumeric: 'tabular-nums',
                        color: PALETTE.ink,
                        ...OPSZ_DISPLAY,
                      }}
                      textStyle={textStyle}
                    >
                      {day.dateNum}
                    </EditorialText>
                  </div>

                  {/* Middle: Ultra-concise 2-line activity copy */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {day.lines.map((line, lineIdx) => (
                      <EditorialText
                        key={lineIdx}
                        wrap
                        style={{
                          fontSize: cjk ? 11.5 : 12,
                          lineHeight: '15px',
                          fontWeight: lineIdx === 0 ? 600 : 500,
                          color: lineIdx === 0 ? PALETTE.ink : PALETTE.inkSecondary,
                        }}
                        textStyle={textStyle}
                      >
                        {line}
                      </EditorialText>
                    ))}
                  </div>

                  {/* Bottom: Sequential animated emerald ✓ Pass pill */}
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      alignSelf: 'flex-start',
                      gap: 4,
                      padding: '3px 8px',
                      borderRadius: 9999,
                      background: badgeBg,
                      transform: badgeScale !== 1 ? `scale(${badgeScale})` : undefined,
                      transformOrigin: 'left center',
                    }}
                  >
                    {day.t > 0.35 ? (
                      <MiniCheckIcon size={10} color="#FFFFFF" />
                    ) : (
                      <span
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 9999,
                          background: day.accent,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <EditorialText
                      style={{ fontSize: 10.5, lineHeight: '13px', fontWeight: 700, color: badgeText }}
                      textStyle={textStyle}
                    >
                      {copy.passBadge}
                    </EditorialText>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Compact Grounded Bento Row Below (Cabin + Packing -> y = 452..578 after 184px scroll) */}
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, width: '100%', flexShrink: 0 }}>
          {/* Left Bento Tile: Pine Hollow Cabin */}
          <div
            data-ski-lift="cabin-pill"
            style={{
              flex: '1.12 0 0',
              minWidth: 1,
              height: 124,
              borderRadius: 20,
              background: PALETTE.surface,
              overflow: 'hidden',
              boxShadow: '0 6px 20px rgba(17, 19, 24, 0.05)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ position: 'relative', height: 56, width: '100%', overflow: 'hidden', flexShrink: 0 }}>
              <ReadyImage
                src={assetUrl(SKI_ASSETS.pineHollow)}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: '50% 48%',
                  display: 'block',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  right: 8,
                  top: 8,
                  width: 20,
                  height: 20,
                  borderRadius: 9999,
                  background: PALETTE.emerald,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.18)',
                }}
              >
                <MiniCheckIcon size={11} color="#FFFFFF" />
              </div>
            </div>
            <div
              style={{
                flex: 1,
                padding: '9px 12px 10px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 2,
              }}
            >
              <EditorialText
                style={{
                  fontSize: 13.5,
                  lineHeight: '17px',
                  fontWeight: 700,
                  color: PALETTE.ink,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                textStyle={textStyle}
              >
                {copy.cabinSummaryTitle}
              </EditorialText>
              <EditorialText
                style={{ fontSize: 11.5, lineHeight: '15px', fontWeight: 600, color: PALETTE.emerald }}
                textStyle={textStyle}
              >
                {copy.cabinSummaryMeta}
              </EditorialText>
            </div>
          </div>

          {/* Right Bento Tile: Compact Packing List */}
          <div
            data-ski-lift="packing"
            style={{
              flex: '0.88 0 0',
              minWidth: 1,
              height: 124,
              borderRadius: 20,
              background: PALETTE.surface,
              padding: '12px 13px',
              boxSizing: 'border-box',
              boxShadow: '0 6px 20px rgba(17, 19, 24, 0.05)',
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
            }}
          >
            <EditorialText
              style={{
                fontSize: 11,
                lineHeight: '14px',
                fontWeight: 700,
                letterSpacing: cjk ? '0.02em' : '0.07em',
                textTransform: 'uppercase',
                color: PALETTE.inkSecondary,
              }}
              textStyle={textStyle}
            >
              {copy.packingTitle}
            </EditorialText>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <div
                    style={{
                      width: 17,
                      height: 17,
                      borderRadius: 9999,
                      background: PALETTE.emerald,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <MiniCheckIcon size={10} color="#FFFFFF" />
                  </div>
                  <EditorialText
                    style={{ fontSize: 13, lineHeight: '16px', fontWeight: 600, color: PALETTE.ink }}
                    textStyle={textStyle}
                  >
                    {copy.item1}
                  </EditorialText>
                </div>
                <AvatarChip initial={copy.memberA} colors={PALETTE.memberA} size={18} ringColor={PALETTE.surface} textStyle={textStyle} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <div
                    style={{
                      width: 17,
                      height: 17,
                      borderRadius: 9999,
                      border: '1.75px solid #CFD5DF',
                      boxSizing: 'border-box',
                      flexShrink: 0,
                    }}
                  />
                  <EditorialText
                    style={{ fontSize: 13, lineHeight: '16px', fontWeight: 500, color: PALETTE.inkSecondary }}
                    textStyle={textStyle}
                  >
                    {copy.item2}
                  </EditorialText>
                </div>
                <AvatarChip initial={copy.memberB} colors={PALETTE.memberB} size={18} ringColor={PALETTE.surface} textStyle={textStyle} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <div
                    style={{
                      width: 17,
                      height: 17,
                      borderRadius: 9999,
                      border: '1.75px solid #CFD5DF',
                      boxSizing: 'border-box',
                      flexShrink: 0,
                    }}
                  />
                  <EditorialText
                    style={{ fontSize: 13, lineHeight: '16px', fontWeight: 500, color: PALETTE.inkSecondary }}
                    textStyle={textStyle}
                  >
                    {copy.item3}
                  </EditorialText>
                </div>
                <AvatarChip initial={copy.memberA} colors={PALETTE.memberA} size={18} ringColor={PALETTE.surface} textStyle={textStyle} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Clean paper dissolve behind Dynamic Island so scrolled-off hero vanishes with zero sliver */}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: SKI_SCREEN.width,
          height: 58,
          background: `linear-gradient(to bottom, ${PALETTE.paper} 0%, ${PALETTE.paper} 80%, rgba(245, 246, 244, 0) 100%)`,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}

// Buck-grade two-phase editorial Space payoff for Ski weekend · Lift tickets (393x852 logical px):
// Phase 1 (f0..f44): Color-blocked glacial alpine confirmation card -> cobalt tap -> emerald Booked ✓ + confetti burst.
// Phase 2 (f44..f92): Full-bleed alpine hero banner -> smooth 2D scroll to Obsidian Lift Passes + 3-Column Bento Itinerary.
export function SkiLiftTicketsSpace(props: SkiLiftTicketsSpaceProps): JSX.Element {
  const { locale, assetUrl } = props;
  const copy = skiLiftCopy(props.project, locale, props.beatId);
  const p =
    props.animate === false
      ? SKI_LIFT_STATE_PROGRESS[props.state ?? 'space']
      : skiLiftTicketsProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const cjk = isCJKLocale(locale);

  const openEased = phase(p.openSpace, 0, 1);
  const confettiElapsedSec =
    props.animate === false
      ? (props.state ?? 'space') === 'booked'
        ? CONFETTI_STATIC_BOOKED_SEC
        : -1
      : confettiElapsedSeconds(props.frame, props.fps);

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="ski-lift-tickets"
      style={{
        position: 'relative',
        width: SKI_SCREEN.width,
        height: SKI_SCREEN.height,
        overflow: 'hidden',
        borderRadius: SKI_SCREEN.radius,
        background: PALETTE.paper,
        color: PALETTE.ink,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        // Keep 'auto' (matching Composition.tsx): 'antialiased' inside Phone3D's matrix3d layer
        // makes Chromium's Skia GPU compositor toggle macOS CoreText stroke weight between frames.
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      {openEased < 1 ? (
        <ConfirmPhase copy={copy} p={p} assetUrl={assetUrl} textStyle={textStyle} cjk={cjk} exitT={openEased} />
      ) : null}
      {openEased > 0 ? (
        <SpacePhase copy={copy} p={p} assetUrl={assetUrl} textStyle={textStyle} cjk={cjk} enterT={openEased} />
      ) : null}
      <ConfettiBurst elapsedSec={confettiElapsedSec} />
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: HOME_INDICATOR.x,
          top: HOME_INDICATOR.y,
          width: HOME_INDICATOR.width,
          height: HOME_INDICATOR.height,
          borderRadius: HOME_INDICATOR.radius,
          background: PALETTE.obsidian,
          transform: `translateX(${HOME_INDICATOR.shiftX}px)`,
        }}
      />
      {props.showPlaceholderLabel && props.placeholderReason ? (
        <div
          data-space-placeholder=""
          lang="en"
          style={{
            position: 'absolute',
            left: 24,
            right: 24,
            bottom: 34,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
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
