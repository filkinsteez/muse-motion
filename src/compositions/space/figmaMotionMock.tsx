import { SpaceLocale, useSpaceCopy } from './strings';
import { useLayoutEffect, type CSSProperties, type JSX, type ReactNode } from 'react';
import { continueRender, delayRender } from '../../engine/readiness';
import type { Locale } from '../../engine/schema';
import { FONT_FAMILIES, FONT_STACK, langAttr } from '../../styles/text';
import { ReadyImage } from '../thread/ReadyImage';
import { useHoldsReadiness } from '../thread/readiness';
import type { AssetUrl } from './familyHub/parts';
import { FIGMA_SCREEN, FigmaPlaceholderPill, riseStyle } from './figmaShared';

// Figma 173:4915 / 173:5001 / 173:5071 are 402x874 motion mocks. They are laid out at that native size and fitted
// to the 393x852 SharedSpace screen with one uniform 2D scale (width fit; ~1.2px of empty status/tab-bar margin is
// trimmed top and bottom).
export const MOTION_MOCK = { width: 402, height: 874, tabBarTop: 788 } as const;
const FIT_SCALE = FIGMA_SCREEN.width / MOTION_MOCK.width;
const FIT_OFFSET_Y = (FIGMA_SCREEN.height - MOTION_MOCK.height * FIT_SCALE) / 2;

const ICON_DIR = 'assets/figma/space/mocks/parts/icons';
export const MOTION_MOCK_ICONS = {
  statusLevels: `${ICON_DIR}/status-levels.svg`,
  statusFocus: `${ICON_DIR}/status-focus.svg`,
  statusSilent: `${ICON_DIR}/status-silent.svg`,
  chevronLeft: `${ICON_DIR}/chevron-left.svg`,
  ellipsis: `${ICON_DIR}/ellipsis.svg`,
  naviconPine: `${ICON_DIR}/navicon-alt-pine.svg`,
  ellipsisPine: `${ICON_DIR}/ellipsis-pine.svg`,
} as const;

const NEWSREADER_FONT = 'assets/fonts/newsreader/newsreader-latin-opsz-normal.woff2';
const NEWSREADER_FAMILY = 'Newsreader Variable';

// SF Pro and Optimistic Mono are local installs (not redistributable); the fallbacks keep metrics close elsewhere.
const SF_PRO_FALLBACK = `-apple-system, BlinkMacSystemFont, "${FONT_FAMILIES.inter}", system-ui, sans-serif`;
export const SF_PRO_STACK = `"SF Pro", "SF Pro Display", ${SF_PRO_FALLBACK}`;
// Chromium snaps the variable "SF Pro" to its named instances, so Figma's Heavy (860) would match Black; the static
// Display Heavy face (weight 800) is the exact Heavy cut at title sizes.
export const SF_PRO_HEAVY_STACK = `"SF Pro Display", "SF Pro", ${SF_PRO_FALLBACK}`;
export const SF_PRO_HEAVY = 800;
export const NEWSREADER_STACK = `"${NEWSREADER_FAMILY}", Georgia, serif`;
export const MONO_STACK = '"Optimistic Mono VF", "Optimistic Mono", "SF Mono", Menlo, monospace';

const newsreaderFaces = new Map<string, FontFace>();

/**
 * Registers the vendored Newsreader face (SIL OFL, assets/fonts/newsreader) on first use and holds render readiness
 * until it loads. A runtime FontFace rather than a CSS import, because the server imports this tree under Node.
 */
export function useNewsreaderFont(assetUrl: AssetUrl): void {
  const url = assetUrl(NEWSREADER_FONT);
  const holds = useHoldsReadiness();
  useLayoutEffect(() => {
    if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) return;
    let face = newsreaderFaces.get(url);
    if (!face) {
      face = new FontFace(NEWSREADER_FAMILY, `url("${url}") format("woff2")`, { weight: '200 800', style: 'normal', display: 'block' });
      document.fonts.add(face);
      newsreaderFaces.set(url, face);
    }
    if (face.status === 'loaded' || face.status === 'error') return;
    const handle = holds ? delayRender(`font ${NEWSREADER_FAMILY}`) : null;
    face
      .load()
      .catch(() => undefined)
      .finally(() => {
        if (handle !== null) continueRender(handle);
      });
  }, [url, holds]);
}

/** Root of a motion-mock space: the 393x852 screen with the 402x874 Figma canvas fitted inside it. */
export function MotionMockScreen(props: {
  screenId: string;
  locale: Locale;
  background: string;
  ink: string;
  showPlaceholderLabel: boolean;
  placeholderReason?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      lang={langAttr(props.locale)}
      data-space-screen={props.screenId}
      style={{
        position: 'relative',
        width: FIGMA_SCREEN.width,
        height: FIGMA_SCREEN.height,
        overflow: 'hidden',
        borderRadius: FIGMA_SCREEN.radius,
        background: props.background,
        color: props.ink,
        fontFamily: FONT_STACK,
        fontVariationSettings: '"DRKM" 0',
        WebkitFontSmoothing: 'auto',
        textAlign: 'left',
        isolation: 'isolate',
      }}
    >
      <div
        data-motion-mock-canvas=""
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: MOTION_MOCK.width,
          height: MOTION_MOCK.height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          transform: `translate(0px, ${FIT_OFFSET_Y.toFixed(4)}px) scale(${FIT_SCALE.toFixed(6)})`,
          transformOrigin: '0 0',
        }}
      >
        <SpaceLocale.Provider value={props.locale}>{props.children}</SpaceLocale.Provider>
      </div>
      <FigmaPlaceholderPill show={props.showPlaceholderLabel} reason={props.placeholderReason} />
    </div>
  );
}

const STATUS_SIDE_WIDTH = (MOTION_MOCK.width - 2 * 9 - 125) / 2;

/** iOS status bar from the mocks: SF Pro time, Focus or Silent glyph, signal/Wi-Fi/battery, optional battery %. */
export function MotionMockStatusBar(props: {
  assetUrl: AssetUrl;
  time: string;
  indicator: 'focus' | 'silent';
  batteryLevel?: string;
}): JSX.Element {
  const indicatorLeft = props.indicator === 'focus' ? 95 : 91;
  return (
    <div aria-hidden data-motion-mock="status-bar" style={{ position: 'absolute', left: 0, top: 0, width: MOTION_MOCK.width, height: 62 }}>
      <div
        style={{
          display: 'flex',
          height: 62,
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '2.333px 9px 0',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: STATUS_SIDE_WIDTH,
            height: 13,
            paddingRight: 6,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <p
            style={{
              margin: 0,
              fontFamily: SF_PRO_STACK,
              fontWeight: 590,
              fontSize: 17,
              lineHeight: '22px',
              color: '#000000',
              whiteSpace: 'nowrap',
            }}
          >
            {props.time}
          </p>
        </div>
        <div style={{ width: 125, height: 37, flexShrink: 0 }} />
        <div
          style={{
            width: STATUS_SIDE_WIDTH,
            height: 13,
            paddingRight: 1,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ReadyImage src={props.assetUrl(MOTION_MOCK_ICONS.statusLevels)} style={{ width: 85.329, height: 13, display: 'block', flexShrink: 0 }} />
        </div>
      </div>
      <ReadyImage
        src={props.assetUrl(props.indicator === 'focus' ? MOTION_MOCK_ICONS.statusFocus : MOTION_MOCK_ICONS.statusSilent)}
        style={{ position: 'absolute', left: indicatorLeft, top: 27, width: 12, height: 12, display: 'block' }}
      />
      {props.batteryLevel ? (
        <div
          style={{
            position: 'absolute',
            left: 336.0815,
            top: 27.0665,
            width: 21,
            height: 10,
            borderRadius: 3,
            background: '#121310',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <p style={{ margin: 0, fontSize: 8.5, lineHeight: '10px', fontWeight: 500, color: '#ffffff', whiteSpace: 'nowrap' }}>
            {props.batteryLevel}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export interface MotionMockNavTheme {
  fill: string;
  stroke: string;
  leadingIcon: string;
  trailingIcon: string;
}

function NavButton(props: { left: number; theme: MotionMockNavTheme; iconSrc: string; label: string }): JSX.Element {
  return (
    <div
      role="img"
      aria-label={props.label}
      style={{
        position: 'absolute',
        left: props.left,
        top: 60,
        width: 46,
        height: 46,
        boxSizing: 'border-box',
        borderRadius: 9999,
        border: `1px solid ${props.theme.stroke}`,
        background: props.theme.fill,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ReadyImage src={props.iconSrc} style={{ width: 20, height: 20, display: 'block' }} />
    </div>
  );
}

/** "Space navigation" from the mocks: two 46px circular buttons at y 60 with an optional centered avatar. */
export function MotionMockNavBar(props: {
  assetUrl: AssetUrl;
  reveal: number;
  theme: MotionMockNavTheme;
  labels: { leading: string; trailing: string };
  children?: ReactNode;
}): JSX.Element {
  return (
    <div
      data-space-nav=""
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: MOTION_MOCK.width,
        height: 114,
        pointerEvents: 'none',
        ...riseStyle(props.reveal, 8, 1),
      }}
    >
      <NavButton left={16} theme={props.theme} iconSrc={props.assetUrl(props.theme.leadingIcon)} label={props.labels.leading} />
      {props.children}
      <NavButton
        left={MOTION_MOCK.width - 16 - 46}
        theme={props.theme}
        iconSrc={props.assetUrl(props.theme.trailingIcon)}
        label={props.labels.trailing}
      />
    </div>
  );
}

export interface MotionMockTabTheme {
  fill: string;
  stroke: string;
  selectedFill: string;
  /** Five tab icons left to right; the selected tab gets `selectedFill`. */
  icons: readonly [string, string, string, string, string];
  selected: 0 | 1;
}

const TAB_WIDTH = 67.4;

/** Floating pill tab bar at y 788 (Figma "Tabs"): 20px side insets, 1px stroke + 4px padding, five 67.4x54 tabs. */
export function MotionMockTabBar(props: { assetUrl: AssetUrl; theme: MotionMockTabTheme }): JSX.Element {
  const { theme } = props;
  return (
    <div
      aria-hidden
      data-motion-mock="tab-bar"
      style={{
        position: 'absolute',
        left: 0,
        top: MOTION_MOCK.tabBarTop,
        width: MOTION_MOCK.width,
        height: 86,
        padding: '0 20px 24px',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'flex-start',
      }}
    >
      <div
        style={{
          flex: '1 0 0',
          minWidth: 1,
          padding: 4,
          boxSizing: 'border-box',
          borderRadius: 9999,
          border: `1px solid ${theme.stroke}`,
          background: theme.fill,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          overflow: 'hidden',
        }}
      >
        {theme.icons.map((icon, i) => (
          <div
            key={icon}
            style={{
              width: TAB_WIDTH,
              height: 54,
              flexShrink: 0,
              borderRadius: 9999,
              background: i === theme.selected ? theme.selectedFill : undefined,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ReadyImage src={props.assetUrl(icon)} style={{ width: 24, height: 24, display: 'block' }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Text helper for the mocks: a nowrap paragraph with the locale text style applied last. */
export function MockText(props: { style: CSSProperties; textStyle: CSSProperties; children: ReactNode; part?: string }): JSX.Element {
  const copy = useSpaceCopy();
  return (
    <p data-part={props.part} style={{ margin: 0, whiteSpace: 'nowrap', ...props.style, ...props.textStyle }}>
      {typeof props.children === 'string' ? copy(props.children) : props.children}
    </p>
  );
}
