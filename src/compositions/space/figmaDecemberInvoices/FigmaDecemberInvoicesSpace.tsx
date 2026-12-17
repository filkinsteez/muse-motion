import { screenText } from '../../../engine/videoCopy';
import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import type { AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import {
  BLUE_SENT_CHECK,
  FIGMA_SCREEN,
  FigmaHomeIndicator,
  FigmaPlaceholderPill,
  FigmaSpaceNavBar,
  easeOutCubic,
  riseStyle,
} from '../figmaShared';
import { DrawnCheck, enterStyle, exitStyle, phase } from '../motion';
import { spaceString } from '../strings';
import {
  FIGMA_INVOICES_STATIC_PROGRESS,
  ctaPressDepth,
  figmaDecemberInvoicesProgress,
} from './timeline';

export interface FigmaDecemberInvoicesSpaceProps {
  frame: Frame;
  fps: number;
  locale: Locale;
  project: Project;
  assetUrl: AssetUrl;
  showPlaceholderLabel: boolean;
  beatId?: string;
  animate?: boolean;
  placeholderReason?: string;
}

const INK = '#111112';
const INK_SUB = '#33373d';
const INK_OWNER = '#555b63';
const BLUE = '#0064d4';
const BLUE_PRESSED = '#0052b3';
const SENT_BG = '#e6f7ff';
const RED = '#cf263e';
const GREEN = '#128a12';
const DIVIDER = '#e5e5e5';

const DONUT_SIZE = 132;
const DONUT_STROKE = 12;
const DONUT_RADIUS = (DONUT_SIZE - DONUT_STROKE) / 2;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

function CollectionsDonut(props: { goalLabel: string; pct: number; textStyle: CSSProperties }): JSX.Element {
  const pct = Math.max(0, Math.min(100, props.pct));
  const dashOffset = DONUT_CIRCUMFERENCE * (1 - pct / 100);
  return (
    <div
      data-figma-invoices="donut"
      style={{
        position: 'relative',
        width: DONUT_SIZE,
        height: DONUT_SIZE,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg
        aria-hidden="true"
        width={DONUT_SIZE}
        height={DONUT_SIZE}
        viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
        style={{ transform: 'rotate(-90deg)', display: 'block' }}
      >
        <circle
          cx={DONUT_SIZE / 2}
          cy={DONUT_SIZE / 2}
          r={DONUT_RADIUS}
          fill="none"
          stroke="#3383dd"
          strokeWidth={DONUT_STROKE}
        />
        {pct > 0 ? (
          <circle
            data-figma-invoices="donut-arc"
            cx={DONUT_SIZE / 2}
            cy={DONUT_SIZE / 2}
            r={DONUT_RADIUS}
            fill="none"
            stroke="#ffffff"
            strokeWidth={DONUT_STROKE}
            strokeDasharray={DONUT_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        ) : null}
      </svg>
      <div
        style={{
          position: 'absolute',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
        }}
      >
        <p
          data-figma-invoices="donut-pct"
          style={{
            margin: 0,
            fontSize: 28,
            lineHeight: '32px',
            fontWeight: 600,
            color: '#ffffff',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            ...props.textStyle,
          }}
        >
          {`${Math.round(pct)}%`}
        </p>
        <p
          style={{
            margin: 0,
            fontSize: 13,
            lineHeight: '16px',
            fontWeight: 400,
            color: 'rgba(255, 255, 255, 0.9)',
            whiteSpace: 'nowrap',
            ...props.textStyle,
          }}
        >
          {props.goalLabel}
        </p>
      </div>
    </div>
  );
}

function FigmaInvoiceRow(props: {
  id: string;
  client: string;
  amount: string;
  owner: string;
  statusBefore: string;
  statusBeforeColor: string;
  statusAfter?: string;
  statusAfterColor?: string;
  statusWeight?: number;
  enterT: number;
  morphT: number;
  divider: boolean;
  textStyle: CSSProperties;
}): JSX.Element {
  const { textStyle } = props;
  const exitT = props.statusAfter ? phase(props.morphT, 0, 0.55) : 0;
  const enterStatusT = props.statusAfter ? phase(props.morphT, 0.35, 1) : 0;

  return (
    <div
      data-figma-invoices={props.id}
      style={{
        position: 'relative',
        width: '100%',
        height: 60.5,
        padding: '10px 14px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        flexShrink: 0,
        ...riseStyle(props.enterT, 12, 1),
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <p
          style={{
            margin: 0,
            fontSize: 16,
            lineHeight: '20px',
            fontWeight: 600,
            color: INK,
            whiteSpace: 'nowrap',
            ...textStyle,
          }}
        >
          {props.client}
        </p>
        <p
          style={{
            margin: 0,
            fontSize: 16,
            lineHeight: '20px',
            fontWeight: 600,
            color: INK,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            ...textStyle,
          }}
        >
          {props.amount}
        </p>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ position: 'relative', height: 18, flex: '1 1 0', minWidth: 0 }}>
          {exitT < 1 ? (
            <p
              data-figma-invoices={`${props.id}-status-before`}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 13.5,
                lineHeight: '18px',
                fontWeight: props.statusWeight ?? 400,
                color: props.statusBeforeColor,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...exitStyle(exitT),
              }}
            >
              {props.statusBefore}
            </p>
          ) : null}
          {props.statusAfter && enterStatusT > 0 ? (
            <p
              data-figma-invoices={`${props.id}-status-after`}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 13.5,
                lineHeight: '18px',
                fontWeight: 500,
                color: props.statusAfterColor ?? BLUE,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...enterStyle(enterStatusT),
              }}
            >
              {props.statusAfter}
            </p>
          ) : null}
        </div>
        <p
          style={{
            margin: 0,
            fontSize: 13.5,
            lineHeight: '18px',
            fontWeight: 400,
            color: INK_OWNER,
            whiteSpace: 'nowrap',
            flexShrink: 0,
            ...textStyle,
          }}
        >
          {props.owner}
        </p>
      </div>
      {props.divider ? (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 1,
            background: DIVIDER,
          }}
        />
      ) : null}
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 161:3916 -> 161:3937 ("December invoices").
export function FigmaDecemberInvoicesSpace(props: FigmaDecemberInvoicesSpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  const p =
    props.animate === false
      ? FIGMA_INVOICES_STATIC_PROGRESS
      : figmaDecemberInvoicesProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const copy = (source: string) => screenText(locale, source);
  const navLabels = {
    menu: spaceString(project, locale, beatId, 'menu'),
    more: spaceString(project, locale, beatId, 'more'),
    avatar: spaceString(project, locale, beatId, 'avatar'),
  };

  const donutPct = 64 * p.donutSweep;
  const press = ctaPressDepth(p.ctaPress);
  const ctaBeforeExit = phase(p.ctaMorph, 0, 0.45);
  const ctaAfterEnter = phase(p.ctaMorph, 0.35, 1);
  const checkDraw = phase(p.ctaMorph, 0.42, 1, easeOutCubic);

  const hdrExit = phase(p.headerFooterMorph, 0, 0.5);
  const hdrEnter = phase(p.headerFooterMorph, 0.35, 1);

  const baseCtaBg = press > 0 ? mixColor(BLUE, BLUE_PRESSED, press) : BLUE;
  const ctaBg = mixColor(baseCtaBg, SENT_BG, p.ctaMorph);
  const ctaRadius = lerp(26, 14, p.ctaMorph);

  const ctaEnterStyle = riseStyle(p.ctaEnter, 14, 1);
  const ctaTransformParts: string[] = [];
  if (typeof ctaEnterStyle.transform === 'string') ctaTransformParts.push(ctaEnterStyle.transform);
  if (press > 0) ctaTransformParts.push(`scale(${(1 - 0.04 * press).toFixed(4)})`);

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="figma-december-invoices"
      style={{
        position: 'relative',
        width: FIGMA_SCREEN.width,
        height: FIGMA_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FIGMA_SCREEN.radius,
        background: FIGMA_SCREEN.background,
        color: INK,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <FigmaSpaceNavBar assetUrl={assetUrl} reveal={p.navTitle} labels={navLabels} />

      {/* Explicit fixed 738px content region: zero mid-animation height reflow */}
      <div
        style={{
          position: 'relative',
          marginTop: FIGMA_SCREEN.navHeight,
          width: FIGMA_SCREEN.width,
          height: FIGMA_SCREEN.contentHeight,
          boxSizing: 'border-box',
          padding: '6px 20px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div data-figma-invoices="header" style={{ width: '100%', ...riseStyle(p.navTitle, 12, 1) }}>
          <h1
            style={{
              margin: 0,
              fontSize: 28,
              lineHeight: '32px',
              fontWeight: 600,
              letterSpacing: '-0.02em',
              color: INK,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('December invoices')}
          </h1>
          <p
            style={{
              margin: '6px 0 0',
              fontSize: 13.5,
              lineHeight: '18px',
              fontWeight: 400,
              color: INK_SUB,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('Lena & Marcus · Muses connected')}
          </p>
        </div>

        {/* Vivid royal-blue Collections KPI card + sweeping 64% SVG donut */}
        <div
          data-figma-invoices="collections-card"
          style={{
            marginTop: 15,
            width: 353,
            height: 196,
            borderRadius: 20,
            background: BLUE,
            padding: '15px 16px 16px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            flexShrink: 0,
            ...riseStyle(p.collectionsCard, 18, 0.96),
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', width: '100%' }}>
            <p style={{ margin: 0, fontSize: 16, lineHeight: '20px', fontWeight: 600, color: '#ffffff', whiteSpace: 'nowrap', ...textStyle }}>
              {copy('Collections')}
            </p>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: '18px', fontWeight: 400, color: 'rgba(255, 255, 255, 0.9)', whiteSpace: 'nowrap', ...textStyle }}>
              {copy('December goal')}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, width: '100%' }}>
            <CollectionsDonut goalLabel={copy('of goal')} pct={donutPct} textStyle={textStyle} />
            <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: '18px', fontWeight: 400, color: 'rgba(255, 255, 255, 0.9)', whiteSpace: 'nowrap', ...textStyle }}>
                {copy('Collected')}
              </p>
              <p
                style={{
                  margin: '1px 0 0',
                  fontSize: 30,
                  lineHeight: '34px',
                  fontWeight: 600,
                  letterSpacing: '-0.02em',
                  color: '#ffffff',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                  ...textStyle,
                }}
              >
                {copy('$6,420')}
              </p>
              <p style={{ margin: '2px 0 0', fontSize: 13.5, lineHeight: '18px', fontWeight: 400, color: 'rgba(255, 255, 255, 0.88)', whiteSpace: 'nowrap', ...textStyle }}>
                {copy('of $10,000 goal')}
              </p>
              <div style={{ marginTop: 4, display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: '18px', fontWeight: 400, color: 'rgba(255, 255, 255, 0.88)', whiteSpace: 'nowrap', ...textStyle }}>
                  {copy('Outstanding')}
                </p>
                <p
                  style={{
                    margin: 0,
                    fontSize: 15.5,
                    lineHeight: '20px',
                    fontWeight: 600,
                    color: '#ffffff',
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                    ...textStyle,
                  }}
                >
                  {copy('$3,880')}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Invoices header + cross-fading status count */}
        <div
          data-figma-invoices="list-header"
          style={{
            marginTop: 18,
            width: 353,
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexShrink: 0,
            ...riseStyle(p.listHeader, 10, 1),
          }}
        >
          <p style={{ margin: 0, fontSize: 16.5, lineHeight: '20px', fontWeight: 600, color: INK, whiteSpace: 'nowrap', ...textStyle }}>
            {copy('Invoices')}
          </p>
          <div style={{ position: 'relative', width: 130, height: 19, flexShrink: 0 }}>
            {hdrExit < 1 ? (
              <p
                data-figma-invoices="count-before"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: '19px',
                  fontWeight: 500,
                  color: BLUE,
                  whiteSpace: 'nowrap',
                  ...textStyle,
                  ...exitStyle(hdrExit),
                }}
              >
                {copy('2 overdue')}
              </p>
            ) : null}
            {hdrEnter > 0 ? (
              <p
                data-figma-invoices="count-after"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: '19px',
                  fontWeight: 500,
                  color: BLUE,
                  whiteSpace: 'nowrap',
                  ...textStyle,
                  ...enterStyle(hdrEnter),
                }}
              >
                {copy('2 sent · Just now')}
              </p>
            ) : null}
          </div>
        </div>

        {/* 4 cascading invoice rows inside fixed 242px white card */}
        <div
          style={{
            marginTop: 8,
            width: 353,
            height: 242,
            borderRadius: 16,
            background: mixColor(FIGMA_SCREEN.background, '#ffffff', p.row1),
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            flexShrink: 0,
          }}
        >
          <FigmaInvoiceRow
            id="row1"
            client="Harbor Café"
            amount={copy('$1,240')}
            owner="Marcus"
            statusBefore={copy('Overdue 12 days')}
            statusBeforeColor={RED}
            statusAfter={copy('Reminder sent')}
            statusAfterColor={BLUE}
            enterT={p.row1}
            morphT={p.row1Morph}
            divider
            textStyle={textStyle}
          />
          <FigmaInvoiceRow
            id="row2"
            client="Willow & Co."
            amount={copy('$860')}
            owner="Lena"
            statusBefore={copy('Paid Dec 2')}
            statusBeforeColor={GREEN}
            statusWeight={500}
            enterT={p.row2}
            morphT={0}
            divider
            textStyle={textStyle}
          />
          <FigmaInvoiceRow
            id="row3"
            client="Northside Market"
            amount={copy('$2,100')}
            owner="Lena"
            statusBefore={copy('Due Dec 10')}
            statusBeforeColor={INK_SUB}
            enterT={p.row3}
            morphT={0}
            divider
            textStyle={textStyle}
          />
          <FigmaInvoiceRow
            id="row4"
            client="Fern Studio"
            amount={copy('$540')}
            owner="Marcus"
            statusBefore={copy('Overdue 5 days')}
            statusBeforeColor={RED}
            statusAfter={copy('Reminder sent')}
            statusAfterColor={BLUE}
            enterT={p.row4}
            morphT={p.row4Morph}
            divider={false}
            textStyle={textStyle}
          />
        </div>

        {/* Bottom royal-blue pill CTA -> tactile press -> soft sky-blue "✓ 2 reminders sent" */}
        <div
          data-figma-invoices="cta"
          style={{
            position: 'relative',
            marginTop: 15,
            width: 353,
            height: 52,
            borderRadius: Number(ctaRadius.toFixed(2)),
            background: ctaBg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            flexShrink: 0,
            opacity: ctaEnterStyle.opacity,
            transform: ctaTransformParts.length ? ctaTransformParts.join(' ') : undefined,
          }}
        >
          {ctaBeforeExit < 1 ? (
            <p
              data-figma-invoices="cta-before"
              style={{
                position: 'absolute',
                margin: 0,
                fontSize: 16.5,
                lineHeight: '22px',
                fontWeight: 500,
                color: '#ffffff',
                whiteSpace: 'nowrap',
                ...textStyle,
                ...exitStyle(ctaBeforeExit),
              }}
            >
              {copy('Send 2 reminders')}
            </p>
          ) : null}
          {ctaAfterEnter > 0 ? (
            <div
              data-figma-invoices="cta-after"
              style={{
                position: 'absolute',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                ...enterStyle(ctaAfterEnter),
              }}
            >
              <DrawnCheck icon={BLUE_SENT_CHECK} size={20} t={checkDraw} />
              <p
                style={{
                  margin: 0,
                  fontSize: 16.5,
                  lineHeight: '22px',
                  fontWeight: 600,
                  color: BLUE,
                  whiteSpace: 'nowrap',
                  ...textStyle,
                }}
              >
                {copy('2 reminders sent')}
              </p>
            </div>
          ) : null}
        </div>

        {/* Footer line: Lena approves -> Lena approved */}
        <div
          data-figma-invoices="footer"
          style={{
            position: 'relative',
            marginTop: 11,
            width: 353,
            height: 18,
            flexShrink: 0,
            ...riseStyle(p.footerEnter, 8, 1),
          }}
        >
          {hdrExit < 1 ? (
            <p
              data-figma-invoices="footer-before"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 12.5,
                lineHeight: '16px',
                fontWeight: 400,
                color: INK_SUB,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...exitStyle(hdrExit),
              }}
            >
              {copy('Lena approves · Marcus owns follow-up')}
            </p>
          ) : null}
          {hdrEnter > 0 ? (
            <p
              data-figma-invoices="footer-after"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 12.5,
                lineHeight: '16px',
                fontWeight: 400,
                color: INK_SUB,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...enterStyle(hdrEnter),
              }}
            >
              {copy('Lena approved · Marcus owns follow-up')}
            </p>
          ) : null}
        </div>
      </div>

      <FigmaHomeIndicator />
      <FigmaPlaceholderPill show={props.showPlaceholderLabel} reason={props.placeholderReason} />
    </div>
  );
}
