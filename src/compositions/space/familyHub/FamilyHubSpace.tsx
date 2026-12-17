import type { CSSProperties, JSX } from 'react';
import { EASINGS } from '../../../engine/easing';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import { CHECKS, DrawnCheck, enterStyle, exitStyle, phase, springPop } from '../motion';
import { SpaceNavBar } from '../SpaceNavBar';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { familyHubCopy, type FamilyHubCopy } from './copy';
import { DayCell, Dots, MusePair, PersonAvatar, SectionHeader, Text, footnoteShift, type AssetUrl } from './parts';
import { familyHubProgress, lerp, mixColor, span, STATE_PROGRESS, type FamilyHubProgress, type FamilyHubState } from './timeline';
import {
  ACTIVITY,
  ASSIGNMENT,
  C,
  CHECKLIST,
  CONTENT,
  DATE_TILE,
  DOTS,
  EVENT_DAYS,
  FAMILY_HUB_SCREEN,
  FH_ASSETS,
  HEART_CHIP,
  HOME_INDICATOR,
  NAV_HEIGHT,
  PERSON,
  PICKUP_CARD,
  PICKUP_DAY,
  CENTERED_NUDGE,
  STRIKE,
  T,
  UNASSIGNED_MARK_SHIFT,
} from './tokens';

export interface FamilyHubSpaceProps {
  frame: Frame; // space clock; the Before state holds until the first step starts
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes `space:<beatId>:<key>` copy overrides
  animate?: boolean; // default true; false shows `state` at every frame
  state?: FamilyHubState; // static state when animate is false (default 'reaction')
  placeholderReason?: string;
}

const fade = (opacity: number): CSSProperties => (opacity < 1 ? { opacity } : {});
const card: CSSProperties = { background: C.card, border: `1px solid ${C.divider}`, borderRadius: 18, boxSizing: 'border-box', width: '100%', overflow: 'hidden' };

function PickupCard(props: { copy: FamilyHubCopy; t: number; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { copy, t, assetUrl, textStyle } = props;
  const tile = { bg: mixColor(C.tileBefore.bg, C.tileAfter.bg, t), text: mixColor(C.tileBefore.text, C.tileAfter.text, t) };
  const exit = phase(t, 0, 0.55);
  const enter = phase(t, 0.35, 1);
  const avatar = phase(t, 0.35, 0.9);
  const check = phase(t, 0.55, 1, EASINGS.easeOutCubic);
  const row = (inset: number): CSSProperties => ({
    position: 'absolute',
    left: inset + ASSIGNMENT.paddingX,
    right: inset + ASSIGNMENT.paddingX,
    top: inset + ASSIGNMENT.paddingY,
    height: ASSIGNMENT.mark,
    display: 'flex',
    alignItems: 'center',
    gap: ASSIGNMENT.gap,
  });
  return (
    <div
      data-fh="pickup"
      style={{
        ...card,
        border: `1px solid ${mixColor(C.cardBorderBefore, C.cardBorderAfter, t)}`,
        borderRadius: PICKUP_CARD.radius,
        padding: `${PICKUP_CARD.paddingY}px ${PICKUP_CARD.paddingX}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: PICKUP_CARD.gap,
      }}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <Text
            style={{ ...T.footnoteSemibold, ...footnoteShift, color: C.eyebrow, letterSpacing: 0.8, textTransform: 'uppercase' }}
            textStyle={textStyle}
          >
            {copy.pickupLabel}
          </Text>
          <Text style={{ ...T.time, color: C.textPrimary }} textStyle={textStyle}>
            {copy.pickupTime}
          </Text>
        </div>
        <div
          style={{
            width: DATE_TILE.width,
            height: DATE_TILE.height,
            boxSizing: 'border-box',
            padding: '8px 0',
            borderRadius: DATE_TILE.radius,
            background: tile.bg,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            flexShrink: 0,
          }}
        >
          <Text style={{ ...T.footnoteMedium, ...footnoteShift, color: tile.text, transform: CENTERED_NUDGE }} textStyle={textStyle}>
            {copy.pickupDay}
          </Text>
          <Text style={{ ...T.body, color: tile.text, transform: CENTERED_NUDGE }} textStyle={textStyle}>
            {copy.pickupDate}
          </Text>
          <div style={{ position: 'relative', width: DOTS.width, height: DOTS.height, flexShrink: 0, transform: CENTERED_NUDGE }}>
            {t < 1 ? <Dots src={assetUrl(FH_ASSETS.dotsTileBefore)} style={{ position: 'absolute', inset: 0, ...fade(1 - t) }} /> : null}
            {t > 0 ? <Dots src={assetUrl(FH_ASSETS.dotsTileAfter)} style={{ position: 'absolute', inset: 0, ...fade(t) }} /> : null}
          </div>
        </div>
      </div>
      {/* One slot morphs: its fill interpolates at a fixed height (zero flex reflow of lower cards), the dashed outline fades, and the rows cross-fade. */}
      <div
        data-fh="assignment"
        style={{
          position: 'relative',
          width: '100%',
          height: ASSIGNMENT.afterHeight,
          borderRadius: ASSIGNMENT.radius,
          background: mixColor(C.unassigned.bg, C.assigned.bg, t),
          overflow: 'hidden',
        }}
      >
        {t < 1 ? (
          <div
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              boxSizing: 'border-box',
              border: `1px dashed ${C.unassigned.border}`,
              borderRadius: ASSIGNMENT.radius,
              ...fade(1 - t),
            }}
          />
        ) : null}
        {exit < 1 ? (
          <div data-fh="unassigned" style={{ ...row(0), ...exitStyle(exit) }}>
            <div
              style={{
                width: ASSIGNMENT.mark,
                height: ASSIGNMENT.mark,
                borderRadius: 30,
                background: C.unassigned.mark,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Text style={{ ...T.unassignedMark, position: 'relative', top: UNASSIGNED_MARK_SHIFT, color: C.unassigned.markText }} textStyle={textStyle}>
                {copy.unassignedMark}
              </Text>
            </div>
            <Text style={{ ...T.assignment, color: C.unassigned.text }} textStyle={textStyle}>
              {copy.needsSomeone}
            </Text>
          </div>
        ) : null}
        {enter > 0 ? (
          <div data-fh="assigned" style={{ ...row(0), ...enterStyle(enter) }}>
            <PersonAvatar
              initial={copy.memberB}
              colors={C.dan}
              size={PERSON.size40}
              textStyle={textStyle}
              style={avatar < 1 ? { transform: `scale(${lerp(0.8, 1, springPop(avatar))})` } : undefined}
            />
            <div style={{ flex: '1 0 0', minWidth: 1, overflow: 'hidden' }}>
              <Text style={{ ...T.assignment, color: C.assigned.text }} textStyle={textStyle}>
                {copy.assigned}
              </Text>
            </div>
            <div style={{ position: 'relative', width: 20, height: 20, flexShrink: 0 }}>
              <DrawnCheck
                icon={CHECKS.assigned}
                size={20}
                t={check}
                style={check < 1 ? { transform: `scale(${lerp(0.75, 1, springPop(check))})` } : undefined}
              />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Week(props: { copy: FamilyHubCopy; t: number; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { copy, t, assetUrl, textStyle } = props;
  const days = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    day: copy[`weekday${n}` as keyof FamilyHubCopy],
    date: copy[`weekdate${n}` as keyof FamilyHubCopy],
  }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.weekTitle} trailing={copy.weekRange} textStyle={textStyle} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', width: '100%' }}>
        {days.map((d, i) => {
          const dots =
            i === PICKUP_DAY ? (
              <div style={{ position: 'relative', width: 24, height: 6, flexShrink: 0 }}>
                {t < 1 ? <Dots src={assetUrl(FH_ASSETS.dotsThuBefore)} style={{ position: 'absolute', inset: 0, ...fade(1 - t) }} /> : null}
                {t > 0 ? <Dots src={assetUrl(FH_ASSETS.dotsThuAfter)} style={{ position: 'absolute', inset: 0, ...fade(t) }} /> : null}
              </div>
            ) : (
              <Dots src={assetUrl(EVENT_DAYS.includes(i) ? FH_ASSETS.dotsDayEvent : FH_ASSETS.dotsDayEmpty)} />
            );
          return <DayCell key={i} day={d.day} date={d.date} active={i === PICKUP_DAY} dots={dots} textStyle={textStyle} />;
        })}
      </div>
    </div>
  );
}

function Checkbox(props: { t: number }): JSX.Element {
  const on = phase(props.t, 0, 0.5, EASINGS.easeOutCubic);
  const draw = phase(props.t, 0.2, 0.75);
  return (
    <div style={{ position: 'relative', width: CHECKLIST.checkbox, height: CHECKLIST.checkbox, flexShrink: 0 }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: 20, background: C.checkboxEmpty }} />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 20,
            background: C.checkboxChecked,
            overflow: 'hidden',
            ...fade(on),
            transform: on < 1 ? `scale(${lerp(0.7, 1, springPop(on))})` : undefined,
          }}
        >
          <DrawnCheck icon={CHECKS.checkbox} size={CHECKLIST.checkIcon} t={draw} style={{ position: 'absolute', left: 4, top: 4 }} />
        </div>
      ) : null}
    </div>
  );
}

function Todos(props: { copy: FamilyHubCopy; t: number; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { copy, t, textStyle } = props;
  const struck = phase(t, 0.25, 0.85);
  const owner = phase(t, 0.3, 0.9);
  const row: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: CHECKLIST.gap,
    height: CHECKLIST.rowHeight,
    boxSizing: 'border-box',
    padding: `${CHECKLIST.paddingY}px ${CHECKLIST.paddingX}px`,
    width: '100%',
    transform: CENTERED_NUDGE,
  };
  const divider = <div style={{ height: 1, width: '100%', background: C.divider, flexShrink: 0 }} />;
  const label = (text: string) => (
    <div style={{ flex: '1 0 0', minWidth: 1, overflow: 'hidden' }}>
      <Text style={{ ...T.subhead, color: C.textPrimary }} textStyle={textStyle}>
        {text}
      </Text>
    </div>
  );
  const maya = <PersonAvatar initial={copy.memberA} colors={C.maya} size={PERSON.size24} textStyle={textStyle} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.todosTitle} textStyle={textStyle} />
      <div data-fh="todos" style={{ ...card, borderRadius: CHECKLIST.radius, display: 'flex', flexDirection: 'column' }}>
        <div style={row}>
          <Checkbox t={t} />
          <div style={{ position: 'relative', flex: '1 0 0', minWidth: 1, overflow: 'hidden' }}>
            {/* The label greys while the strike draws across it from the left. */}
            <span style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
              <Text style={{ ...T.subhead, color: mixColor(C.textPrimary, STRIKE.color, struck) }} textStyle={textStyle}>
                {copy.todo1}
              </Text>
              {struck > 0 ? (
                <span
                  aria-hidden
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${struck * 100}%`,
                    backgroundImage: `linear-gradient(${STRIKE.color}, ${STRIKE.color})`,
                    backgroundRepeat: 'no-repeat',
                    backgroundSize: `100% ${STRIKE.thickness}px`,
                    backgroundPosition: `0 ${STRIKE.top}px`,
                  }}
                />
              ) : null}
            </span>
          </div>
          <div style={{ position: 'relative', width: PERSON.size24, height: PERSON.size24, flexShrink: 0 }}>
            {owner < 1 ? (
              <div style={{ position: 'absolute', inset: 0, ...fade(1 - owner), transform: owner > 0 ? `scale(${1 - 0.15 * owner})` : undefined }}>{maya}</div>
            ) : null}
            {owner > 0 ? (
              <div style={{ position: 'absolute', inset: 0, ...fade(owner), transform: owner < 1 ? `scale(${lerp(0.85, 1, springPop(owner))})` : undefined }}>
                <PersonAvatar initial={copy.memberB} colors={C.dan} size={PERSON.size24} textStyle={textStyle} />
              </div>
            ) : null}
          </div>
        </div>
        {divider}
        <div style={row}>
          <Checkbox t={0} />
          {label(copy.todo2)}
          {maya}
        </div>
        {divider}
        <div style={row}>
          <Checkbox t={0} />
          {label(copy.todo3)}
          {maya}
        </div>
      </div>
    </div>
  );
}

function HeartChip(props: { copy: FamilyHubCopy; t: number; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { t } = props;
  const filled = phase(t, 0, 0.45);
  const pop = t > 0 && t < 1 ? 1 + 0.18 * Math.sin(Math.PI * phase(t, 0, 0.85, EASINGS.easeOutCubic)) : 1;
  return (
    <div
      data-fh="heart"
      style={{
        display: 'flex',
        alignItems: 'center',
        boxSizing: 'border-box',
        width: lerp(HEART_CHIP.widthAfter, HEART_CHIP.widthReacted, t),
        height: HEART_CHIP.icon + 2 * HEART_CHIP.paddingY,
        padding: `${HEART_CHIP.paddingY}px ${HEART_CHIP.paddingX}px`,
        borderRadius: HEART_CHIP.radius,
        background: mixColor(C.heartChip, C.heartChipReacted, t),
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      <div style={{ position: 'relative', width: HEART_CHIP.icon, height: HEART_CHIP.icon, flexShrink: 0, transform: pop !== 1 ? `scale(${pop})` : undefined }}>
        {filled < 1 ? (
          <ReadyImage src={props.assetUrl(FH_ASSETS.heartOutline)} style={{ position: 'absolute', inset: 0, width: 18, height: 18, display: 'block', ...fade(1 - filled) }} />
        ) : null}
        {filled > 0 ? (
          <ReadyImage src={props.assetUrl(FH_ASSETS.heartFilled)} style={{ position: 'absolute', inset: 0, width: 18, height: 18, display: 'block', ...fade(filled) }} />
        ) : null}
      </div>
      {t > 0 ? (
        <Text
          style={{ ...T.footnoteSemibold, ...footnoteShift, marginLeft: HEART_CHIP.countGap, color: C.reactionCount, ...fade(phase(t, 0.4, 1)) }}
          textStyle={props.textStyle}
        >
          {props.copy.reactionCount}
        </Text>
      ) : null}
    </div>
  );
}

function Activity(props: { copy: FamilyHubCopy; p: FamilyHubProgress; assetUrl: AssetUrl; textStyle: CSSProperties }): JSX.Element {
  const { copy, p, assetUrl, textStyle } = props;
  const t = p.activity;
  const exit = phase(t, 0, 0.5);
  const enter = phase(t, 0.3, 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.activityTitle} textStyle={textStyle} />
      <div data-fh="activity" style={{ ...card, borderRadius: ACTIVITY.radius, padding: `0 ${ACTIVITY.paddingX}px` }}>
        <div style={{ position: 'relative', height: lerp(ACTIVITY.before.height, ACTIVITY.after.height, t) }}>
          {exit < 1 ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: ACTIVITY.before.paddingY,
                padding: `${ACTIVITY.before.rowPaddingY}px 0`,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                ...exitStyle(exit),
              }}
            >
              <Text style={{ ...T.footnote, ...footnoteShift, color: C.textSecondary }} textStyle={textStyle}>
                {copy.activityBefore}
              </Text>
            </div>
          ) : null}
          {enter > 0 ? (
            <div
              data-fh="activity-after"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: ACTIVITY.after.paddingY,
                padding: `${ACTIVITY.after.rowPaddingY}px 0`,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                ...enterStyle(enter),
              }}
            >
              <MusePair assetUrl={assetUrl} />
              <div style={{ flex: '1 0 0', minWidth: 1, overflow: 'hidden' }}>
                <Text style={{ ...T.subheadMedium, color: C.textPrimary }} textStyle={textStyle}>
                  {copy.activityAfter}
                </Text>
              </div>
              <HeartChip copy={copy} t={p.reaction} assetUrl={assetUrl} textStyle={textStyle} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// Figma 39:2320 → 39:2346 → 39:2372 at 393x852 logical px, as one deterministic payoff.
export function FamilyHubSpace(props: FamilyHubSpaceProps): JSX.Element {
  const { locale, assetUrl } = props;
  const copy = familyHubCopy(props.project, locale, props.beatId);
  const p = props.animate === false ? STATE_PROGRESS[props.state ?? 'reaction'] : familyHubProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="familyHub"
      style={{
        position: 'relative',
        width: FAMILY_HUB_SCREEN.width,
        height: FAMILY_HUB_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FAMILY_HUB_SCREEN.radius,
        background: C.background,
        color: C.textPrimary,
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
          width: FAMILY_HUB_SCREEN.width,
          height: FAMILY_HUB_SCREEN.height - NAV_HEIGHT,
          boxSizing: 'border-box',
          padding: `0 ${CONTENT.paddingX}px`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: CONTENT.gap,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.headingGap, width: '100%' }}>
          <Text style={{ ...T.heading, color: C.textPrimary }} textStyle={textStyle}>
            {copy.title}
          </Text>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <PersonAvatar initial={copy.memberA} colors={C.maya} size={PERSON.size24} textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
                <PersonAvatar initial={copy.memberB} colors={C.dan} size={PERSON.size24} textStyle={textStyle} />
              </div>
              <Text style={{ ...T.subheadMedium, color: C.textPrimary }} textStyle={textStyle}>
                {copy.sharedWith}
              </Text>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <MusePair assetUrl={assetUrl} />
              <Text style={{ ...T.footnote, ...footnoteShift, color: C.textSecondary }} textStyle={textStyle}>
                {copy.musesConnected}
              </Text>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
          <PickupCard copy={copy} t={p.assign} assetUrl={assetUrl} textStyle={textStyle} />
        </div>
        <Week copy={copy} t={p.assign} assetUrl={assetUrl} textStyle={textStyle} />
        <Todos copy={copy} t={p.todo} assetUrl={assetUrl} textStyle={textStyle} />
        <Activity copy={copy} p={p} assetUrl={assetUrl} textStyle={textStyle} />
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
          background: C.homeIndicator,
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
