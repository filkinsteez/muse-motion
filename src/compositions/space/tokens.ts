// Figma file TKGDKdTAx6urxoYiBvgiIV, frame 8:702 "Space" (393x852 logical px).
// Only the nav bar is live Figma UI; everything below it is two JPEG phone captures (layers 8:958 and
// 8:959) stitched into one scroll column, so the build animation reveals regions of those captures.
export const FIGMA_SPACE = {
  url: 'https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Muse-Network-Launch?node-id=8-702',
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  nodeId: '8:702',
  nodeName: 'Space',
} as const;

export const SPACE_SCREEN = { width: 393, height: 852 } as const;

export const COLORS = {
  background: '#f8faf9',
  content: '#f7f9f8',
  contentStroke: 'rgba(0, 0, 0, 0.05)',
  glassFill: 'rgba(255, 255, 255, 0.76)',
  glassShadow: 'rgba(0, 0, 0, 0.12)',
  avatarShadow: 'rgba(0, 0, 0, 0.08)',
  placeholderFill: '#ffd60a',
  placeholderText: '#111112',
} as const;

export const FRAME_RADIUS = 50;

export const SCRIM = {
  height: 144,
  gradient:
    'linear-gradient(to bottom, rgba(252, 252, 252, 0.84) 0%, rgba(252, 252, 252, 0.6) 50%, rgba(252, 252, 252, 0) 100%)',
} as const;

// Thread Nav Bar 8:960: a 1fr/2fr/1fr grid (gap 10, padding 60/20/10) resolved to absolute positions.
export const NAV = {
  buttonSize: 44,
  iconSize: 20,
  iconInset: 12,
  top: 60,
  leadingX: 20,
  avatarX: 174.5,
  trailingX: 329,
} as const;

// Glass buttons 8:963 / 8:968: DROP_SHADOW radius 40 at (0, 8) shown behind the 76% fill, so it is drawn as
// a blurred disc under the button (Figma radius = 2x CSS blur). The GLASS effect's frost/refraction has
// nothing behind it to distort here and is not reproduced; its −45° light reads as a faint top-right rim.
export const GLASS = {
  shadowOffsetY: 8,
  shadowBlurPx: 20,
  rim: 'inset -1px 1px 0px rgba(255, 255, 255, 0.9)',
} as const;

// Avatar 8:966: 44px circle, DROP_SHADOW radius 12 at (0, 4); .Base Avatar image box 66x66 at (−10.78, 0).
export const AVATAR = {
  size: 44,
  shadow: `0px 4px 12px 0px ${COLORS.avatarShadow}`,
  imageBox: 66,
  imageX: -10.78,
  imageY: 0,
} as const;

export const CONTENT = { top: 126, height: 726 } as const;

// Image crops from the layers' imageTransform; each capture is drawn at 393.13x852 logical px.
export interface CaptureSlice {
  path: string;
  top: number;
  height: number;
  imageTop: number;
}
export const CAPTURE_WIDTH = 393.13;
export const CAPTURE_HEIGHT = 852;
export const CAPTURE_LEFT = -0.067;
export const CAPTURE_SLICES: readonly CaptureSlice[] = [
  { path: 'assets/figma/space/space-capture-a.jpg', top: 154, height: 548, imageTop: -141 },
  { path: 'assets/figma/space/space-capture-b.jpg', top: 702, height: 373, imageTop: -320 },
];

export const ICONS = {
  menu: 'assets/figma/space/icons/navicon-alt.svg',
  more: 'assets/figma/space/icons/ellipsis.svg',
} as const;

export const AVATAR_IMAGE = 'assets/figma/space/avatar-jollybot-space.png';

// Windows onto the captured content, in frame px, listed bottom-to-top. Section cuts sit in plain
// background (measured on the Figma render). Card shadows fill the 12px gutters (x 190.5–202.5,
// y 767–779), so neighbouring card windows overlap there: the card revealed earlier is drawn on top with
// an alpha ramp across the gutter, the later card covers the gutter at full alpha underneath. Every pixel
// keeps full-alpha coverage, so the finished build recomposes the frame exactly, and mid-build a lone
// card's shadow fades out instead of ending in a hard line. The ramps assume BUILD_ORDER reveals
// card-r1-right and card-r2-left before card-r1-left and card-r2-right.
export interface SpaceRegion {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fade?: { left?: number; right?: number; top?: number; bottom?: number };
}
const GUTTER = { x0: 190.5, x1: 202.5, y0: 767, y1: 779 } as const;
const GUTTER_FADE = 12;
const region = (
  id: string,
  label: string,
  [x0, y0, x1, y1]: [number, number, number, number],
  fade?: SpaceRegion['fade'],
): SpaceRegion => ({ id, label, x: x0, y: y0, width: x1 - x0, height: y1 - y0, fade });
export const SPACE_REGIONS: readonly SpaceRegion[] = [
  region('header', 'Field Notebook header and search', [0, 154, 393, 252]),
  region('stats', 'Finds / species / places counts', [0, 252, 393, 348]),
  region('filters', 'All finds / Identified / Unknowns', [0, 348, 393, 403]),
  region('starter', 'Starter specimens note', [0, 403, 393, 486]),
  region('card-r1-left', 'Coast live oak card (Sep 2, newest)', [0, 486, GUTTER.x1, GUTTER.y1]),
  region('card-r2-right', 'Second-row card, right', [GUTTER.x0, GUTTER.y0, 393, 852]),
  region('card-r1-right', 'Coyote brush card (Sep 1)', [GUTTER.x0, 486, 393, GUTTER.y1], {
    left: GUTTER_FADE,
    bottom: GUTTER_FADE,
  }),
  region('card-r2-left', 'Second-row card, left', [0, GUTTER.y0, GUTTER.x1, 852], { right: GUTTER_FADE, top: GUTTER_FADE }),
];

// Build order. The newest entry (Coast live oak, Sep 2) stands in for the item the agents just added.
export const BUILD_ORDER: readonly string[] = [
  'header',
  'stats',
  'filters',
  'starter',
  'card-r1-right',
  'card-r2-left',
  'card-r2-right',
  'card-r1-left',
];

export const BUILD = {
  revealSeconds: 10 / 24,
  staggerSeconds: 4 / 24,
  lastItemPauseSeconds: 8 / 24,
  shiftPx: 12,
  easing: 'easeOutCubic',
} as const;

// Accessibility strings (nothing below the nav bar is live text). Defaults come from Figma: the icon
// components' descriptions, the avatar variant name, and the capture's visible headline.
export const STRING_DEFAULTS = {
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Jollybot',
  content: 'Field Notebook: What’s growing out there?',
} as const;
export type SpaceStringKey = keyof typeof STRING_DEFAULTS;

export const TYPE_PLACEHOLDER = { fontSize: 11, lineHeight: '14px', fontWeight: 600 } as const;
