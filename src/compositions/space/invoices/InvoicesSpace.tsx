import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import { MusePair, SectionHeader, Text, footnoteShift, type AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import { CHECKS, DrawnCheck, enterStyle, exitStyle, phase, springPop } from '../motion';
import { SpaceNavBar } from '../SpaceNavBar';
import { COLORS as SPACE_COLORS, TYPE_PLACEHOLDER } from '../tokens';
import { invoicesCopy, type InvoicesCopy } from './copy';
import { INVOICES_STATE_PROGRESS, invoicesProgress, pressDepth, type InvoicesProgress, type InvoicesState } from './timeline';
import {
  APPROVAL,
  CHIP,
  CHIP_TONES,
  COLLECTIONS,
  CONTENT,
  HOME_INDICATOR,
  IC,
  INVOICE_ASSETS,
  INVOICES_SCREEN,
  IT,
  LIST,
  NAV_HEIGHT,
  PERSON,
  RING,
  type ChipTone,
} from './tokens';

export interface InvoicesSpaceProps {
  frame: Frame; // space clock; the Before state holds until Approve is pressed
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string; // scopes `space:<beatId>:<key>` copy overrides
  animate?: boolean; // default true; false shows `state` at every frame
  state?: InvoicesState; // static state when animate is false (default 'after')
  placeholderReason?: string;
}

type TextStyle = CSSProperties;
const card: CSSProperties = { background: IC.card, border: `1px solid ${IC.divider}`, boxSizing: 'border-box', width: '100%', overflow: 'hidden' };

function Initial(props: { initial: string; colors: { bg: string; text: string }; textStyle: TextStyle; style?: CSSProperties }): JSX.Element {
  return (
    <div
      style={{
        width: PERSON.size,
        height: PERSON.size,
        boxSizing: 'border-box',
        borderRadius: 9999,
        border: `${PERSON.border}px solid ${IC.white}`,
        background: props.colors.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <Text style={{ ...IT.initial24, color: props.colors.text, textAlign: 'center' }} textStyle={props.textStyle}>
        {props.initial}
      </Text>
    </div>
  );
}

function Chip(props: { tone: ChipTone; label: string; textStyle: TextStyle; style?: CSSProperties }): JSX.Element {
  const tone = CHIP_TONES[props.tone];
  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        padding: `${CHIP.paddingY}px ${CHIP.paddingRight}px ${CHIP.paddingY}px ${CHIP.paddingLeft}px`,
        borderRadius: 9999,
        background: tone.fill,
        flexShrink: 0,
        ...props.style,
      }}
    >
      {tone.tint ? <div aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: 9999, background: tone.tint, opacity: 0.1 }} /> : null}
      <Text style={{ ...IT.subheadSemibold, position: 'relative', color: tone.text }} textStyle={props.textStyle}>
        {props.label}
      </Text>
    </div>
  );
}

// A status chip that morphs from its Before label to its After label: both chips sit in one slot at the row's
// left edge and cross-fade, so nothing else in the row moves.
function MorphChip(props: {
  t: number;
  before: { tone: ChipTone; label: string };
  after: { tone: ChipTone; label: string };
  textStyle: TextStyle;
}): JSX.Element {
  const exit = phase(props.t, 0, 0.6);
  const enter = phase(props.t, 0.3, 1);
  const layer: CSSProperties = { position: 'absolute', left: 0, top: 0, transformOrigin: 'left center' };
  return (
    <div style={{ position: 'relative', flex: '1 0 0', minWidth: 1, height: CHIP.paddingY * 2 + 20 }}>
      {exit < 1 ? <Chip tone={props.before.tone} label={props.before.label} textStyle={props.textStyle} style={{ ...layer, ...exitStyle(exit) }} /> : null}
      {enter > 0 ? <Chip tone={props.after.tone} label={props.after.label} textStyle={props.textStyle} style={{ ...layer, ...enterStyle(enter) }} /> : null}
    </div>
  );
}

function ApprovalCard(props: { copy: InvoicesCopy; p: InvoicesProgress; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, textStyle } = props;
  const t = props.p.card;
  const depth = pressDepth(props.p.press);
  const exit = phase(t, 0, 0.45);
  const enter = phase(t, 0.35, 1);
  const pop = phase(t, 0.35, 0.9);
  const draw = phase(t, 0.5, 1);
  const height = lerp(APPROVAL.before.height, APPROVAL.after.height, t);
  return (
    <div
      data-invoices="approval"
      style={{
        ...card,
        position: 'relative',
        height,
        borderRadius: APPROVAL.radius,
        border: `1px solid ${IC.approvalBorder}`,
        background: mixColor(IC.card, IC.approvalSent, t),
      }}
    >
      {exit < 1 ? (
        <div
          data-invoices="approval-before"
          style={{
            position: 'absolute',
            left: APPROVAL.paddingX,
            right: APPROVAL.paddingX,
            top: APPROVAL.before.paddingY,
            display: 'flex',
            flexDirection: 'column',
            gap: APPROVAL.before.gap,
            ...exitStyle(exit),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: APPROVAL.rowGap }}>
            <div
              style={{
                width: APPROVAL.before.mark,
                height: APPROVAL.before.mark,
                borderRadius: APPROVAL.markRadius,
                background: IC.markBefore,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Text style={{ ...IT.markCount, color: IC.markText }} textStyle={textStyle}>
                {copy.remindersCount}
              </Text>
            </div>
            <Text style={{ ...IT.headline, color: IC.textPrimary }} textStyle={textStyle}>
              {copy.remindersReady}
            </Text>
          </div>
          <div
            data-invoices="approve"
            style={{
              height: APPROVAL.button.height,
              boxSizing: 'border-box',
              padding: `0 ${APPROVAL.button.paddingX}px`,
              borderRadius: 9999,
              background: mixColor(IC.approve, IC.approvePressed, depth),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: depth > 0 ? `scale(${1 - 0.035 * depth})` : undefined,
            }}
          >
            <Text style={{ ...IT.bodyMedium, color: IC.white }} textStyle={textStyle}>
              {copy.approve}
            </Text>
          </div>
        </div>
      ) : null}
      {enter > 0 ? (
        <div
          data-invoices="approval-after"
          style={{
            position: 'absolute',
            left: APPROVAL.paddingX,
            right: APPROVAL.paddingX,
            top: APPROVAL.after.paddingY,
            display: 'flex',
            alignItems: 'center',
            gap: APPROVAL.rowGap,
            ...enterStyle(enter),
          }}
        >
          <div
            style={{
              width: APPROVAL.after.mark,
              height: APPROVAL.after.mark,
              borderRadius: APPROVAL.markRadius,
              background: IC.markAfter,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transform: pop < 1 ? `scale(${lerp(0.82, 1, springPop(pop))})` : undefined,
            }}
          >
            <DrawnCheck icon={CHECKS.sent} size={APPROVAL.check} t={draw} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <Text style={{ ...IT.headline, color: IC.sentHeadline }} textStyle={textStyle}>
              {copy.remindersSent}
            </Text>
            <Text style={{ ...IT.footnoteMedium, ...footnoteShift, color: IC.sentMeta }} textStyle={textStyle}>
              {copy.justNow}
            </Text>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Collections(props: { copy: InvoicesCopy; assetUrl: AssetUrl; textStyle: TextStyle }): JSX.Element {
  const { copy, textStyle } = props;
  const metricRow: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.collectionsTitle} textStyle={textStyle} />
      <div
        data-invoices="collections"
        style={{
          ...card,
          borderRadius: COLLECTIONS.radius,
          padding: `${COLLECTIONS.paddingY}px ${COLLECTIONS.paddingX}px`,
          display: 'flex',
          alignItems: 'center',
          gap: COLLECTIONS.gap,
        }}
      >
        <div style={{ position: 'relative', width: COLLECTIONS.ring, height: COLLECTIONS.ring, flexShrink: 0 }}>
          <ReadyImage src={props.assetUrl(INVOICE_ASSETS.goalTrack)} style={{ position: 'absolute', left: 0, top: 0, width: COLLECTIONS.ring, height: COLLECTIONS.ring, display: 'block' }} />
          <ReadyImage
            src={props.assetUrl(INVOICE_ASSETS.collectedShare)}
            style={{ position: 'absolute', left: RING.share.left, top: RING.share.top, width: RING.share.width, height: RING.share.height, display: 'block', maxWidth: 'none' }}
          />
          <Text style={{ ...IT.ringValue, position: 'absolute', left: RING.label.left, top: RING.label.top, color: IC.ringValue }} textStyle={textStyle}>
            {copy.collectedPercent}
          </Text>
        </div>
        <div style={{ flex: '1 0 0', minWidth: 1, display: 'flex', flexDirection: 'column', gap: COLLECTIONS.totalsGap }}>
          <div style={metricRow}>
            <Text style={{ ...IT.subheadMedium, color: IC.collectedLabel }} textStyle={textStyle}>
              {copy.collectedLabel}
            </Text>
            <Text style={{ ...IT.metric, color: IC.textPrimary }} textStyle={textStyle}>
              {copy.collectedAmount}
            </Text>
          </div>
          <Text style={{ ...IT.footnote, ...footnoteShift, color: IC.metricMuted }} textStyle={textStyle}>
            {copy.goal}
          </Text>
          <div style={{ height: 1, width: '100%', background: IC.metricDivider }} />
          <div style={metricRow}>
            <Text style={{ ...IT.subheadMedium, color: IC.metricMuted }} textStyle={textStyle}>
              {copy.outstandingLabel}
            </Text>
            <Text style={{ ...IT.metric, color: IC.textPrimary }} textStyle={textStyle}>
              {copy.outstandingAmount}
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
}

function InvoiceRow(props: {
  id: string;
  client: string;
  amount: string;
  status: JSX.Element;
  owner: JSX.Element;
  meta?: { label: string; opacity: number };
  textStyle: TextStyle;
}): JSX.Element {
  const { textStyle } = props;
  return (
    <div
      data-invoices={props.id}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: LIST.rowGap,
        padding: `${LIST.rowPaddingY}px ${LIST.rowPaddingX}px`,
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
        <Text style={{ ...IT.bodyMedium, color: IC.textPrimary }} textStyle={textStyle}>
          {props.client}
        </Text>
        <Text style={{ ...IT.bodySemibold, color: IC.textPrimary }} textStyle={textStyle}>
          {props.amount}
        </Text>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
        {props.status}
        <div style={{ display: 'flex', alignItems: 'center', gap: LIST.followUpGap, flexShrink: 0 }}>
          {props.meta && props.meta.opacity > 0 ? (
            <Text style={{ ...IT.footnote, ...footnoteShift, color: IC.textSecondary, ...enterStyle(props.meta.opacity) }} textStyle={textStyle}>
              {props.meta.label}
            </Text>
          ) : null}
          {props.owner}
        </div>
      </div>
    </div>
  );
}

function Invoices(props: { copy: InvoicesCopy; p: InvoicesProgress; textStyle: TextStyle }): JSX.Element {
  const { copy, p, textStyle } = props;
  const lena = <Initial initial={copy.memberA} colors={IC.lena} textStyle={textStyle} />;
  const marcus = <Initial initial={copy.memberB} colors={IC.marcus} textStyle={textStyle} />;
  const divider = <div style={{ height: 1, width: '100%', background: IC.divider, flexShrink: 0 }} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: CONTENT.sectionGap, width: '100%' }}>
      <SectionHeader title={copy.invoicesTitle} textStyle={textStyle} />
      <div data-invoices="list" style={{ ...card, borderRadius: LIST.radius, display: 'flex', flexDirection: 'column' }}>
        <InvoiceRow
          id="row1"
          client={copy.client1}
          amount={copy.amount1}
          status={<MorphChip t={p.chip1} before={{ tone: 'destructive', label: copy.status1Before }} after={{ tone: 'blue', label: copy.status1After }} textStyle={textStyle} />}
          owner={marcus}
          textStyle={textStyle}
        />
        {divider}
        <InvoiceRow
          id="row2"
          client={copy.client2}
          amount={copy.amount2}
          status={<MorphChip t={p.chip2} before={{ tone: 'success', label: copy.status2Before }} after={{ tone: 'success', label: copy.status2After }} textStyle={textStyle} />}
          owner={lena}
          meta={{ label: copy.meta2After, opacity: phase(p.chip2, 0.5, 1) }}
          textStyle={textStyle}
        />
        {divider}
        <InvoiceRow id="row3" client={copy.client3} amount={copy.amount3} status={<Chip tone="neutral" label={copy.status3} textStyle={textStyle} />} owner={lena} textStyle={textStyle} />
        {divider}
        <InvoiceRow
          id="row4"
          client={copy.client4}
          amount={copy.amount4}
          status={<MorphChip t={p.chip4} before={{ tone: 'destructive', label: copy.status4Before }} after={{ tone: 'blue', label: copy.status4After }} textStyle={textStyle} />}
          owner={marcus}
          textStyle={textStyle}
        />
      </div>
    </div>
  );
}

// Figma 39:2476 → 39:2501 at 393x852 logical px, as one deterministic payoff.
export function InvoicesSpace(props: InvoicesSpaceProps): JSX.Element {
  const { locale, assetUrl } = props;
  const copy = invoicesCopy(props.project, locale, props.beatId);
  const p = props.animate === false ? INVOICES_STATE_PROGRESS[props.state ?? 'after'] : invoicesProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="invoices"
      style={{
        position: 'relative',
        width: INVOICES_SCREEN.width,
        height: INVOICES_SCREEN.height,
        overflow: 'hidden',
        borderRadius: INVOICES_SCREEN.radius,
        background: IC.background,
        color: IC.textPrimary,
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
          width: INVOICES_SCREEN.width,
          height: INVOICES_SCREEN.height - NAV_HEIGHT,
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
          <Text style={{ ...IT.heading, color: IC.textPrimary }} textStyle={textStyle}>
            {copy.title}
          </Text>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <Initial initial={copy.memberA} colors={IC.lena} textStyle={textStyle} style={{ marginRight: PERSON.overlap }} />
                <Initial initial={copy.memberB} colors={IC.marcus} textStyle={textStyle} />
              </div>
              <Text style={{ ...IT.subheadMedium, color: IC.textPrimary }} textStyle={textStyle}>
                {copy.sharedWith}
              </Text>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <MusePair assetUrl={assetUrl} theirs={INVOICE_ASSETS.museRobot} />
              <Text style={{ ...IT.footnote, ...footnoteShift, color: IC.textSecondary }} textStyle={textStyle}>
                {copy.musesConnected}
              </Text>
            </div>
          </div>
        </div>
        <ApprovalCard copy={copy} p={p} assetUrl={assetUrl} textStyle={textStyle} />
        <Collections copy={copy} assetUrl={assetUrl} textStyle={textStyle} />
        <Invoices copy={copy} p={p} textStyle={textStyle} />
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
          background: IC.homeIndicator,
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
