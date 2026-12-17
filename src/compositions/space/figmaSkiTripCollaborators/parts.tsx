import { useSpaceCopy } from '../strings';
import type { CSSProperties, JSX, ReactNode } from 'react';
import { PHONE_DIMS } from '../../device3d/specs';
import { offsetContour, squircleContour } from '../../device3d/squircle';
import { ReadyImage } from '../../thread/ReadyImage';
import type { AssetUrl } from '../familyHub/parts';
import { FIGMA_SCREEN } from '../figmaShared';

const PARTS = 'assets/figma/space/mocks/parts/ski-trip';

// @3x crops and originals from Figma 170:1800 → 59:25760. The nav buttons are cut from the 170:1800 export so their
// glass refraction of the sky matches; each fades out into the photo they were cut from.
export const SKI_TRIP_ASSETS = {
  landscape: 'assets/figma/space/mocks/parts/ski-trip/ski-landscape.png',
  space: `${PARTS}/space-weekend-ski-trip@3x.png`,
  navMenu: `${PARTS}/nav-menu@3x.png`,
  navAvatar: `${PARTS}/nav-avatar@3x.png`,
  navMore: `${PARTS}/nav-more@3x.png`,
  skiIcon: `${PARTS}/ski-icon.png`,
} as const;

export const AVATARS = {
  luis: `${PARTS}/avatar-luis.png`,
  priya: `${PARTS}/avatar-priya.png`,
  jay: `${PARTS}/avatar-jay.png`,
  amisha: `${PARTS}/avatar-amisha.png`,
  maja: `${PARTS}/avatar-maja.png`,
  michal: `${PARTS}/avatar-michal.png`,
  polly: `${PARTS}/avatar-polly.png`,
  ante: `${PARTS}/avatar-ante.png`,
  lana: `${PARTS}/avatar-lana.png`,
  you: `${PARTS}/avatar-you.png`,
} as const;

export interface GlyphSpec {
  src: string;
  w: number;
  h: number;
}

const glyph = (name: string, w: number, h: number): GlyphSpec => ({ src: `${PARTS}/icons/${name}.svg`, w, h });

// Figma exports the vector "Union" of each icon; `w`/`h` are its natural size, centred in the icon's frame.
export const GLYPHS = {
  userBadgePlus: glyph('user-badge-plus', 22.2269, 22.375),
  globe: glyph('globe', 21.75, 21.75),
  pencil: glyph('pencil', 20.3047, 20.3047),
  speechBubble: glyph('speech-bubble', 23.75, 21.6076),
  chevronLeft: glyph('chevron-left', 20, 20),
  link: glyph('link', 21.985, 21.985),
  userBadgeSearch: glyph('user-badge-search', 22.2273, 22.3753),
  plus: glyph('plus', 20, 20),
  check: glyph('check', 20, 20),
  squiggle: glyph('squiggle', 12, 12),
  instagram: glyph('instagram', 12, 12),
  x: glyph('x', 7.89013, 7.89013),
  ellipsis: glyph('ellipsis', 16.6667, 3.33333),
  eye: glyph('eye', 19.7918, 14.292),
  hand: glyph('hand', 18.5712, 19.8291),
  wrench: glyph('wrench', 19.5672, 19.6085),
  trash: glyph('trash', 18.125, 18.9583),
} as const;

export const COLORS = {
  ink: '#111112',
  secondary: 'rgba(0, 4, 9, 0.588)',
  tertiary: 'rgba(0, 7, 17, 0.369)',
  destructive: '#cf263e',
  blue: '#0064d4',
  divider: 'rgba(0, 0, 0, 0.1)',
  grabber: 'rgba(0, 8, 20, 0.29)',
  scrim: 'rgba(0, 0, 0, 0.2)',
  sheet: '#ffffff',
  fullSheet: '#f3f4f5',
  highlight: '#f3f4f5',
  badge: '#fcfcfc',
  menu: '#f9f9f9',
} as const;

export const SHADOWS = {
  sheet: '0 12px 75px rgba(0, 0, 0, 0.12)',
  // Figma's Glass effect also stacks ±40pt inner shadows; CSS renders those as a dark band, so only the edge is kept.
  glass: '1.25px 0 0 -0.75px #d0d0d0, -1.25px 0 0 -0.75px #d0d0d0, 0 0 0 0.5px #d0d0d0, 0 8px 15px rgba(0, 0, 0, 0.02)',
  menu: '1.25px 0 0 -0.75px #d0d0d0, -1.25px 0 0 -0.75px #d0d0d0, 0 0 0 0.5px #d0d0d0, 0 8px 40px rgba(0, 0, 0, 0.12)',
  museBadge: '0 1px 2px rgba(0, 0, 0, 0.25)',
  chipBadge: '0 1.519px 3.039px rgba(0, 0, 0, 0.25)',
  linkBadge: '0 0 2px rgba(0, 0, 0, 0.08), 0 0 4px rgba(0, 0, 0, 0.04)',
} as const;

export type TextRole = 'title3' | 'title3Medium' | 'body' | 'bodyMedium' | 'subheadline' | 'subheadlineMedium' | 'footnote' | 'caption1' | 'caption2';

const ROLE_FONT: Record<TextRole, { size: number; line: number; weight: number }> = {
  title3: { size: 20, line: 28, weight: 600 },
  title3Medium: { size: 20, line: 28, weight: 500 },
  body: { size: 17, line: 22, weight: 400 },
  bodyMedium: { size: 17, line: 22, weight: 500 },
  subheadline: { size: 15, line: 20, weight: 400 },
  subheadlineMedium: { size: 15, line: 20, weight: 500 },
  footnote: { size: 13, line: 18, weight: 500 },
  caption1: { size: 12, line: 16, weight: 400 },
  caption2: { size: 9, line: 13, weight: 400 },
};

export function textStyle(role: TextRole, color: string = COLORS.ink): CSSProperties {
  const f = ROLE_FONT[role];
  return { margin: 0, fontSize: f.size, lineHeight: `${f.line}px`, fontWeight: f.weight, color, whiteSpace: 'nowrap' };
}

/** Fixed-position text line; `align` centres it on `x + width / 2` or right-aligns it to `x + width`. */
export function Label(props: {
  x: number;
  y: number;
  width?: number;
  role: TextRole;
  color?: string;
  align?: 'left' | 'center';
  wrap?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}): JSX.Element {
  const copy = useSpaceCopy();
  return (
    <p
      style={{
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: props.width,
        textAlign: props.align ?? 'left',
        ...textStyle(props.role, props.color),
        whiteSpace: props.wrap ? 'normal' : 'nowrap',
        ...props.style,
      }}
    >
      {typeof props.children === 'string' ? copy(props.children) : props.children}
    </p>
  );
}

export function Img(props: { assetUrl: AssetUrl; src: string; x: number; y: number; w: number; h: number; style?: CSSProperties }): JSX.Element {
  return (
    <ReadyImage
      src={props.assetUrl(props.src)}
      style={{ position: 'absolute', left: props.x, top: props.y, width: props.w, height: props.h, display: 'block', maxWidth: 'none', ...props.style }}
    />
  );
}

/** An icon glyph centred in its square `frame` whose top-left is (x, y). */
export function Glyph(props: { assetUrl: AssetUrl; glyph: GlyphSpec; x: number; y: number; frame: number; style?: CSSProperties }): JSX.Element {
  const { glyph: g } = props;
  return (
    <Img
      assetUrl={props.assetUrl}
      src={g.src}
      x={props.x + (props.frame - g.w) / 2}
      y={props.y + (props.frame - g.h) / 2}
      w={g.w}
      h={g.h}
      style={props.style}
    />
  );
}

export function Avatar(props: { assetUrl: AssetUrl; src: string; x: number; y: number; size: number }): JSX.Element {
  return (
    <Img
      assetUrl={props.assetUrl}
      src={props.src}
      x={props.x}
      y={props.y}
      w={props.size}
      h={props.size}
      style={{ borderRadius: 9999, objectFit: 'cover' }}
    />
  );
}

/** Figma's sheet gutter (--semantic-spacing/sheet-gutters): half sheets float this far inside the screen edges. */
export const FLOATING_SHEET_GUTTER = 8;

// The phone's display outline in screen points; Phone3D clips this screen to the same superellipse.
const DISPLAY_OUTLINE = squircleContour({
  width: FIGMA_SCREEN.width,
  height: FIGMA_SCREEN.height,
  cornerRadius: PHONE_DIMS.screenCornerRadius / PHONE_DIMS.ptToWorld,
  exponent: PHONE_DIMS.squircleExponent,
  pullbackRatio: PHONE_DIMS.squirclePullbackRatio,
  segmentsPerCorner: 48,
  straightSubdivisions: 1,
});

/** The display outline's bottom run pulled in by `gutter`, in screen points, plus the y where its corners start curving. */
export function floatingBottomOutline(gutter: number): { cornerTop: number; points: { x: number; y: number }[] } {
  const hw = FIGMA_SCREEN.width / 2;
  const hh = FIGMA_SCREEN.height / 2;
  const outline = offsetContour(DISPLAY_OUTLINE, -gutter).map((p) => ({ x: p.x + hw, y: hh - p.y }));
  const leftEdge = outline.filter((p) => p.y > hh && Math.abs(p.x - gutter) < 1e-6);
  const cornerTop = Math.max(...leftEdge.map((p) => p.y));
  return { cornerTop, points: outline.filter((p) => p.y >= cornerTop - 1e-6) };
}

const FLOATING_BOTTOM = floatingBottomOutline(FLOATING_SHEET_GUTTER);
const CAP_OVERLAP = 12;
const MIDDLE_CLEARANCE = 2;

export type SheetBottom = 'floating' | 'offscreen';

/**
 * A sheet panel whose top edge can glide down by `inset`. Every piece moves by transform alone (layout boxes snap
 * to whole points, which steps visibly once the phone is zoomed in): a rounded top cap rides the inset, a straight
 * middle stretches between the caps, and a bottom cap closes it. Pieces only overlap where all of them have straight
 * sides, so no square corner can poke past a rounded one at any inset. A 'floating' sheet's bottom corners follow the
 * display outline pulled in by the gutter, so the wallpaper gap around it stays even all the way round; an
 * 'offscreen' sheet runs past the bottom of the screen.
 */
export function SheetPanel(props: {
  screenLeft: number;
  screenTop: number;
  width: number;
  height: number;
  inset?: number;
  radius: number;
  bottom: SheetBottom;
  background: string;
  shadow: string;
}): JSX.Element {
  const { screenLeft, screenTop, width, height, radius, background } = props;
  const inset = props.inset ?? 0;
  const floating = props.bottom === 'floating';
  const curveHeight = floating ? screenTop + height - FLOATING_BOTTOM.cornerTop : 0;
  const shadowHeight = height - curveHeight;
  const middleHeight = height - curveHeight - (floating ? MIDDLE_CLEARANCE : 0) - radius;
  const capTop = FLOATING_BOTTOM.cornerTop - CAP_OVERLAP;
  const stretch = (base: number) => (Math.abs(inset) > 1e-4 ? `scaleY(${((base - inset) / base).toFixed(5)})` : undefined);
  const capPath = floating
    ? `M${screenLeft} ${capTop}${FLOATING_BOTTOM.points.map((p) => `L${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join('')}L${screenLeft + width} ${capTop}Z`
    : '';
  return (
    <>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height: shadowHeight,
          borderRadius: `${radius}px ${radius}px 0 0`,
          boxShadow: props.shadow,
          transformOrigin: '0 100%',
          transform: stretch(shadowHeight),
        }}
      />
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height: radius * 2,
          background,
          borderRadius: `${radius}px ${radius}px 0 0`,
          transform: translate(0, inset),
        }}
      />
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: radius,
          width,
          height: middleHeight,
          background,
          transformOrigin: '0 100%',
          transform: stretch(middleHeight),
        }}
      />
      {floating ? (
        <svg
          aria-hidden
          width={width}
          height={screenTop + height - capTop}
          viewBox={`${screenLeft} ${capTop} ${width} ${screenTop + height - capTop}`}
          style={{ position: 'absolute', left: 0, top: capTop - screenTop, display: 'block', overflow: 'visible' }}
        >
          <path d={capPath} fill={background} />
        </svg>
      ) : null}
    </>
  );
}

/** Figma's Glass/Regular circular button (picker back + add buttons). */
export function GlassCircle(props: { x: number; y: number; size: number; fill?: string; children?: ReactNode; style?: CSSProperties }): JSX.Element {
  return (
    <div
      style={{
        position: 'absolute',
        left: props.x,
        top: props.y,
        width: props.size,
        height: props.size,
        borderRadius: 9999,
        background: props.fill ?? 'rgba(248, 248, 248, 0.75)',
        boxShadow: SHADOWS.glass,
        ...props.style,
      }}
    >
      {props.children}
    </div>
  );
}

export function translate(x: number, y: number): string | undefined {
  if (Math.abs(x) < 1e-4 && Math.abs(y) < 1e-4) return undefined;
  return `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px)`;
}

/** Scale about the element's centre, applied only when it differs from 1. */
export function pressScale(amount: number, depth: number): string | undefined {
  const s = 1 - depth * amount;
  return Math.abs(s - 1) < 1e-5 ? undefined : `scale(${s.toFixed(5)})`;
}
