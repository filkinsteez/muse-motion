import { screenText } from '../../../engine/videoCopy';
import type { CSSProperties, JSX } from 'react';
import type { Frame, Locale, Project } from '../../../engine/schema';
import { FONT_STACK, langAttr, localeTextStyle } from '../../../styles/text';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { lerp, mixColor } from '../familyHub/timeline';
import {
  FIGMA_MOCK_ASSETS,
  FIGMA_SCREEN,
  FigmaHomeIndicator,
  FigmaPlaceholderPill,
  FigmaSpaceNavBar,
  easeOutCubic,
  riseStyle,
} from '../figmaShared';
import { CHECKS, DrawnCheck, enterStyle, exitStyle, phase, springPop } from '../motion';
import { spaceString } from '../strings';
import { FIGMA_SHOPPING_STATIC_PROGRESS, figmaSaturdayShoppingProgress } from './timeline';

export interface FigmaSaturdayShoppingSpaceProps {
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
const INK_MUTED = '#6d737a';
const INK_SUB = '#33373d';
const BLUE = '#0064d4';
const HIGHLIGHT_BG = '#e6f7ff';
const DIVIDER = '#e2e2e2';

function ShoppingCheckbox(props: { t: number }): JSX.Element {
  const on = phase(props.t, 0, 0.45, easeOutCubic);
  const draw = phase(props.t, 0.2, 0.92, easeOutCubic);
  return (
    <div style={{ position: 'relative', width: 20, height: 20, flexShrink: 0 }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 9999,
          background: '#eeeff0',
        }}
      />
      {on > 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 9999,
            background: BLUE,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: on,
            transform: on < 1 ? `scale(${lerp(0.68, 1, springPop(on)).toFixed(4)})` : undefined,
          }}
        >
          <DrawnCheck icon={CHECKS.checkbox} size={11} t={draw} />
        </div>
      ) : null}
    </div>
  );
}

function ShoppingRow(props: {
  id: string;
  title: string;
  subtitleBefore: string;
  subtitleAfter?: string;
  qty: string;
  enterT: number;
  checkT: number;
  strikeT: number;
  highlightT: number;
  showDivider: boolean;
  height?: number;
  textStyle: CSSProperties;
}): JSX.Element {
  const { textStyle } = props;
  const subExit = props.subtitleAfter ? phase(props.strikeT, 0, 0.55) : 0;
  const subEnter = props.subtitleAfter ? phase(props.strikeT, 0.35, 1) : 0;
  const insetX = lerp(0, 10, props.highlightT);
  const titleColor = mixColor(INK, INK_MUTED, props.strikeT);

  return (
    <div
      data-shopping={props.id}
      style={{
        position: 'relative',
        width: 353,
        height: props.height ?? 52,
        boxSizing: 'border-box',
        borderRadius: 12,
        background: props.highlightT > 0 ? mixColor('rgba(230, 247, 255, 0)', HIGHLIGHT_BG, props.highlightT) : undefined,
        padding: `0 ${insetX.toFixed(2)}px`,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexShrink: 0,
        ...riseStyle(props.enterT, 12, 1),
      }}
    >
      <ShoppingCheckbox t={props.checkT} />
      <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <div style={{ position: 'relative', alignSelf: 'flex-start', maxWidth: '100%' }}>
          <p
            style={{
              margin: 0,
              fontSize: 15.5,
              lineHeight: '20px',
              fontWeight: 500,
              color: titleColor,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {props.title}
          </p>
          {props.strikeT > 0 ? (
            <div
              aria-hidden
              data-shopping={`${props.id}-strike`}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: '52%',
                height: 1.4,
                background: INK_MUTED,
                transformOrigin: 'left center',
                transform: props.strikeT < 1 ? `scaleX(${props.strikeT.toFixed(4)})` : undefined,
              }}
            />
          ) : null}
        </div>
        <div style={{ position: 'relative', height: 17, width: '100%' }}>
          {subExit < 1 ? (
            <p
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 12.8,
                lineHeight: '17px',
                fontWeight: 400,
                color: INK_SUB,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...exitStyle(subExit),
              }}
            >
              {props.subtitleBefore}
            </p>
          ) : null}
          {props.subtitleAfter && subEnter > 0 ? (
            <p
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                margin: 0,
                fontSize: 12.8,
                lineHeight: '17px',
                fontWeight: 400,
                color: INK_SUB,
                whiteSpace: 'nowrap',
                ...textStyle,
                ...enterStyle(subEnter),
              }}
            >
              {props.subtitleAfter}
            </p>
          ) : null}
        </div>
      </div>
      <p
        style={{
          margin: 0,
          fontSize: 14,
          lineHeight: '18px',
          fontWeight: 400,
          color: INK,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          ...textStyle,
        }}
      >
        {props.qty}
      </p>
      {props.showDivider ? (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 1,
            background: DIVIDER,
            opacity: 1 - props.highlightT,
          }}
        />
      ) : null}
    </div>
  );
}

// Pixel-faithful motion-design React Space for Figma 161:1601 -> 161:1622 ("Saturday shopping").
export function FigmaSaturdayShoppingSpace(props: FigmaSaturdayShoppingSpaceProps): JSX.Element {
  const { locale, assetUrl, project, beatId } = props;
  const p =
    props.animate === false
      ? FIGMA_SHOPPING_STATIC_PROGRESS
      : figmaSaturdayShoppingProgress(props.frame, props.fps);
  const textStyle = localeTextStyle(locale);
  const copy = (source: string) => screenText(locale, source);
  const navLabels = {
    menu: spaceString(project, locale, beatId, 'menu'),
    more: spaceString(project, locale, beatId, 'more'),
    avatar: spaceString(project, locale, beatId, 'avatar'),
  };

  const countExit = phase(p.tomatoStrike, 0, 0.55);
  const countEnter = phase(p.tomatoStrike, 0.35, 1);
  const footExit = phase(p.footerSwap, 0, 0.5);
  const footEnter = phase(p.footerSwap, 0.35, 1);

  return (
    <div
      lang={langAttr(locale)}
      data-space-screen="figma-saturday-shopping"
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
          padding: '3px 20px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div data-shopping="header" style={{ width: '100%', ...riseStyle(p.navTitle, 12, 1) }}>
          <h1
            style={{
              margin: 0,
              fontSize: 30,
              lineHeight: '34px',
              fontWeight: 600,
              letterSpacing: '-0.02em',
              color: INK,
              whiteSpace: 'nowrap',
              ...textStyle,
            }}
          >
            {copy('Saturday shopping')}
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
            {copy('Maya & Dan · Shared shopping list')}
          </p>
        </div>

        {/* Illustrated grocery hero card */}
        <div
          data-shopping="hero-card"
          style={{
            marginTop: 14,
            width: 353,
            height: 220,
            borderRadius: 14,
            overflow: 'hidden',
            background: '#faf5e5',
            flexShrink: 0,
            ...riseStyle(p.heroCard, 18, 0.95),
          }}
        >
          <ReadyImage
            src={assetUrl(FIGMA_MOCK_ASSETS.saturdayShoppingIllustration)}
            style={{ width: 353, height: 220, display: 'block', objectFit: 'cover' }}
          />
        </div>

        {/* Shopping list header + live basket count */}
        <div
          data-shopping="list-header"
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
            {copy('Shopping list')}
          </p>
          <div style={{ position: 'relative', width: 120, height: 19, flexShrink: 0 }}>
            {countExit < 1 ? (
              <p
                data-shopping="count-before"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: '19px',
                  fontWeight: 400,
                  color: INK_SUB,
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                  ...textStyle,
                  ...exitStyle(countExit),
                }}
              >
                {copy('1 of 5 in basket')}
              </p>
            ) : null}
            {countEnter > 0 ? (
              <p
                data-shopping="count-after"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: '19px',
                  fontWeight: 400,
                  color: INK_SUB,
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                  ...textStyle,
                  ...enterStyle(countEnter),
                }}
              >
                {copy('2 of 5 in basket')}
              </p>
            ) : null}
          </div>
        </div>

        {/* 5 cascading grocery rows (fixed height = 260px, zero layout reflow) */}
        <div style={{ marginTop: 8, width: 353, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <ShoppingRow
            id="row1"
            title={copy('Tomatoes')}
            subtitleBefore={copy('Maya added')}
            subtitleAfter={copy('In basket · Dan, just now')}
            qty={copy('6 ripe')}
            enterT={p.row1}
            checkT={p.tomatoCheck}
            strikeT={p.tomatoStrike}
            highlightT={p.tomatoHighlight}
            showDivider
            height={58}
            textStyle={textStyle}
          />
          <ShoppingRow
            id="row2"
            title={copy('Fresh basil')}
            subtitleBefore={copy('Maya added')}
            qty={copy('1 bunch')}
            enterT={p.row2}
            checkT={0}
            strikeT={0}
            highlightT={0}
            showDivider
            textStyle={textStyle}
          />
          <ShoppingRow
            id="row3"
            title={copy('Rigatoni')}
            subtitleBefore={copy('In basket · Dan')}
            qty={copy('500 g')}
            enterT={p.row3}
            checkT={1}
            strikeT={1}
            highlightT={0}
            showDivider
            textStyle={textStyle}
          />
          <ShoppingRow
            id="row4"
            title={copy('Mozzarella')}
            subtitleBefore={copy('Maya added')}
            qty={copy('2 balls')}
            enterT={p.row4}
            checkT={0}
            strikeT={0}
            highlightT={0}
            showDivider
            textStyle={textStyle}
          />
          <ShoppingRow
            id="row5"
            title={copy('Sourdough')}
            subtitleBefore={copy('Dan added')}
            qty={copy('1 loaf')}
            enterT={p.row5}
            checkT={0}
            strikeT={0}
            highlightT={0}
            showDivider={false}
            textStyle={textStyle}
          />
        </div>

        {/* Bottom live status bar with blue left indicator */}
        <div
          data-shopping="footer"
          style={{
            marginTop: 18,
            width: 353,
            height: 36,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexShrink: 0,
            ...riseStyle(p.footer, 12, 1),
          }}
        >
          <div style={{ width: 4, height: 32, borderRadius: 2, background: BLUE, flexShrink: 0 }} />
          <div style={{ position: 'relative', flex: '1 1 0', height: 36, minWidth: 0 }}>
            {footExit < 1 ? (
              <div
                data-shopping="footer-before"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                  ...exitStyle(footExit),
                }}
              >
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: '17px', fontWeight: 600, color: INK, whiteSpace: 'nowrap', ...textStyle }}>
                  {copy('Dan is shopping for Saturday')}
                </p>
                <p style={{ margin: 0, fontSize: 12.8, lineHeight: '17px', fontWeight: 400, color: INK_SUB, whiteSpace: 'nowrap', ...textStyle }}>
                  {copy('Maya’s list, one market run')}
                </p>
              </div>
            ) : null}
            {footEnter > 0 ? (
              <div
                data-shopping="footer-after"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                  ...enterStyle(footEnter),
                }}
              >
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: '17px', fontWeight: 600, color: INK, whiteSpace: 'nowrap', ...textStyle }}>
                  {copy('Dan added tomatoes to the basket')}
                </p>
                <p style={{ margin: 0, fontSize: 12.8, lineHeight: '17px', fontWeight: 400, color: INK_SUB, whiteSpace: 'nowrap', ...textStyle }}>
                  {copy('Maya sees the updated list')}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <FigmaHomeIndicator />
      <FigmaPlaceholderPill show={props.showPlaceholderLabel} reason={props.placeholderReason} />
    </div>
  );
}
