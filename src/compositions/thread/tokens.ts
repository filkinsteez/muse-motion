import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, frame 0:106 "Conversation History" (393x852 logical px).
export const FIGMA_SOURCE = {
  url: 'https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Untitled?node-id=0-106',
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  nodeId: '0:106',
  nodeName: 'Conversation History',
} as const;

export const COLORS = {
  background: '#fcfcfc',
  scrim: 'rgba(0, 0, 0, 0.2)',
  sheet: '#f3f4f5',
  navBar: 'rgba(243, 244, 245, 0.8)',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  textTertiary: 'rgba(0, 7, 17, 0.37)',
  divider: 'rgba(0, 0, 0, 0.1)',
  elevated: '#ffffff',
  mediaStroke: 'rgba(0, 0, 0, 0.06)',
  glassFill: 'rgba(248, 248, 248, 0.75)',
  glassOutline: '#c4c5c6',
  glassDropShadow: 'rgba(0, 0, 0, 0.02)',
  // Figma draws this 2px stroke outside the 393x852 frame, so it is not part of the screen.
  frameStroke: 'rgba(0, 0, 0, 0.1)',
  placeholderFill: '#ffd60a',
  placeholderText: '#111112',
} as const;

// The Figma frame's 52px corners and outside stroke stand in for the device screen; the device aperture
// clips the real screen, so only the dev harness applies them.
export const FRAME = { width: 393, height: 852, radius: 52, outsideStroke: 2 } as const;

// The sheet is rounded with an antialiased clip-path rather than overflow + border-radius, and paints its
// colour past its own edges inside that clip, so the nav bar's backdrop blur only ever samples sheet colour
// (never the scrim, shadow, or whatever sits outside the screen in the corner wedges). The drop shadow is a
// separate element because the clip would cut it off.
export const SHEET = {
  top: 62,
  height: 790,
  radius: 34,
  shadow: '0px 12px 75px 0px rgba(0, 0, 0, 0.12)',
  clip: 'inset(0 round 34px 34px 0 0)',
  backdropBleed: 24,
} as const;

export const NAV_BAR = { height: 76, padding: 16, buttonSize: 44, buttonPadding: 12, iconSize: 20 } as const;

// Figma 0:140 has a PROGRESSIVE background blur: radius 10 at the top edge, 0 at the bottom edge.
// Figma blur radii are twice the CSS blur() standard deviation.
export const NAV_BAR_BLUR = { topBlurPx: 5, layers: 5 } as const;

// Figma's glass button effects use blend modes CSS shadows cannot express: the #d0d0d0 outline is
// LINEAR_BURN (≈ #c4c5c6 over the nav bar), the #282828 inner shadows are LINEAR_DODGE (they brighten the
// rim to white), and the #e6e6e6 inner shadow is LINEAR_BURN (a faint darkening under the top rim).
// The GLASS effect's frost radius 6 maps to a 3px backdrop blur; its refraction is not reproduced.
export const GLASS_BUTTON = {
  shadow: [
    `1.25px 0px 0px -0.75px ${COLORS.glassOutline}`,
    `-1.25px 0px 0px -0.75px ${COLORS.glassOutline}`,
    `0px 0px 0px 0.5px ${COLORS.glassOutline}`,
    `0px 8px 15px 0px ${COLORS.glassDropShadow}`,
  ].join(', '),
  innerShadow: [
    'inset 0px 42px 2px -40px #ffffff',
    'inset 0px -46px 4px -40px #ffffff',
    'inset 0px 50px 12px -40px rgba(0, 0, 0, 0.03)',
  ].join(', '),
  frostBlurPx: 3,
} as const;

// The scroll view starts below the nav bar; Figma only shows the bottom-scrolled state.
export const LIST = { paddingTop: 20, paddingX: 16, paddingBottom: 24, gap: 16, topInset: NAV_BAR.height } as const;

export const ROW = { gap: 10, paddingRight: 10, headerGap: 4 } as const;

export const AVATAR = { size: 40, border: 1, radius: 40, imageBox: 48, imageRadius: 10 } as const;

export const STAR_BADGE = { size: 20, offset: 22, radius: 24, iconSize: 12, iconInset: 4 } as const;

// Markers are drawn by hand, right-aligned in the indent: Figma leaves 1.5px more room between
// the marker and the item text than Chromium's ::marker does.
export const LIST_ITEM = { indent: 22.5, gap: 8, markerGap: 5 } as const;

export const FOOTER = { paddingTop: 16, paddingX: 32, gap: 2 } as const;

export const FONT_VARIATION = '"DRKM" 0';

export const TYPE = {
  name: { fontSize: 15, lineHeight: '20px', fontWeight: 600 },
  meta: { fontSize: 13, lineHeight: '18px', fontWeight: 400 },
  body: { fontSize: 15, lineHeight: '20px', fontWeight: 400 },
  title: { fontSize: 17, lineHeight: '22px', fontWeight: 500 },
  footnote: { fontSize: 13, lineHeight: '18px', fontWeight: 400 },
  footnoteEmphasized: { fontSize: 13, lineHeight: '18px', fontWeight: 600 },
  placeholder: { fontSize: 11, lineHeight: '14px', fontWeight: 600 },
} satisfies Record<string, CSSProperties>;

export const NAME_LINE_HEIGHT = 20;
export const BODY_LINE_HEIGHT = 20;

// Chromium places 13/18 Optimistic AI VF glyphs ~1px higher than Figma does (15/20 and 17/22 match),
// measured against the Figma render; applied as a paint-only offset.
export const FOOTNOTE_BASELINE_SHIFT = 1;

export const ICONS = {
  chevronLeft: 'assets/figma/icons/chevron-left.svg',
  x: 'assets/figma/icons/x.svg',
  star: 'assets/figma/icons/star-badge.svg',
} as const;

// Image framing inside the 48px avatar image box, ported from the Figma layers (0:121 Nomos, 0:129 Jollybot).
// `top` is in the circle's padding box (inside the 1px border); crop values are % of the image box.
export interface AvatarFraming {
  top: number;
  crop?: { left: number; top: number; width: number; height: number };
}
export const DEFAULT_AVATAR_FRAMING: AvatarFraming = { top: 3 };
export const AVATAR_FRAMING: Record<string, AvatarFraming> = {
  'assets/figma/avatars/jollybot.png': { top: 4, crop: { left: -3.05, top: -2.63, width: 105.19, height: 105.43 } },
  'assets/figma/avatars/nomos.png': { top: 3 },
};

// Figma's frame reads "Conversion history" (a typo); the corrected title is the default.
export const DEFAULT_TITLE = 'Conversation history';

export const FOOTER_TEXT = {
  title: 'End of conversation history',
  body: 'You can review the entire exchange between your Muses above.',
} as const;

export const PLACEHOLDER_USER_CHAT = 'PLACEHOLDER — awaiting approved user-chat design';

export const ANIMATION = {
  rowShiftPx: 12,
  rowEasing: 'easeOutCubic',
  scrollSeconds: 10 / 24,
  scrollEasing: 'easeOutCubic',
  typingDotSize: 6,
  typingDotGap: 4,
  typingDotLift: 0.45,
  typingPeriodSeconds: 0.75,
} as const;

export const TYPING_ROW_HEIGHT = Math.max(AVATAR.size, NAME_LINE_HEIGHT + BODY_LINE_HEIGHT);
