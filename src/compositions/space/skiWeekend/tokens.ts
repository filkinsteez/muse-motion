import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, Page 1: 39:2398 "Ski weekend · Before", 39:2424 "· Booked" and
// 39:2450 "· Packing" (393x852). One layout: the lodging card trades its three options for the booked cabin
// at the same 280px height, the itinerary days fill in, then Goggles is checked off.
export const SKI_FIGMA = {
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  before: '39:2398',
  booked: '39:2424',
  packing: '39:2450',
} as const;

export const SKI_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const SC = {
  background: '#f8faf9',
  card: '#ffffff',
  divider: 'rgba(0, 0, 0, 0.1)',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  white: '#ffffff',
  homeIndicator: '#111112',
  dateChip: '#edeff0',
  neutralChip: '#f3f4f5',
  chipText: '#444a53',
  optionTile: '#f3f4f5',
  bookedBorder: 'rgba(8, 102, 255, 0.16)',
  booked: { bg: '#e7f5ec', text: '#236440' },
  countdown: { bg: '#e8f1ff', text: '#0866ff' },
  dayBefore: '#f1f3f4',
  dayLabel: '#344252',
  dayEmpty: '#626870',
  checkboxEmpty: '#eeeff0',
  checkboxChecked: '#0064d4',
  packedRow: '#eef5ff',
  memberA: { bg: '#ffebc0', text: '#734d00' },
  memberB: { bg: '#ffdfd0', text: '#9e3a18' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

// Figma sets text above 24px at optical size 24, where Chromium's automatic optical sizing would use the px size
// (measured against the 2x exports: the 32px and 30px lines match within 0.3px instead of running ~1% narrow).
const OPSZ_CAP: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

export const ST = {
  heading: { ...font(32, 38, 600), ...OPSZ_CAP },
  cabin: { ...font(30, 36, 600), ...OPSZ_CAP },
  lodging: font(22, 27, 600),
  body: font(17, 22, 600),
  subhead: font(15, 20, 400),
  subheadMedium: font(15, 20, 500),
  subheadSemibold: font(15, 20, 600),
  dayLine: font(14, 18, 500),
  footnote: font(13, 18, 400),
  footnoteMedium: font(13, 18, 500),
  footnoteSemibold: font(13, 18, 600),
  dayLabel: { ...font(13, 18, 600), letterSpacing: 0.8, textTransform: 'uppercase' },
  dayEmpty: font(20, 22, 500),
  initial24: font(11, 14, 600),
  initial40: font(17, 22, 600),
} as const satisfies Record<string, CSSProperties>;

// Chromium sets 30/36 Optimistic AI VF text ~1px higher than Figma (as with 13/18, see thread/tokens).
export const CABIN_BASELINE_SHIFT = 1;
// Optimistic AI VF has no check mark; Figma's fallback glyph matches the system UI font's, not Noto Sans JP's.
export const SYMBOL_FONT = 'system-ui';

export const NAV_HEIGHT = 114;
export const CONTENT = { paddingX: 20, gap: 12, headingGap: 5, sectionGap: 6 } as const;
export const CHIP = { paddingX: 10, paddingY: 4, radius: 30 } as const;
export const PERSON = { size: 24, border: 1.5, overlap: -5, big: 40, bigBorder: 2 } as const;

// The lodging card is 353x280 (1px stroke in layout) in every state. Positions below are from the padding box,
// i.e. Figma's coordinates minus the stroke.
const INNER_WIDTH = 353 - 2 - 2 * 14;
const OPTION_WIDTH = (INNER_WIDTH - 2 * 6) / 3;
export const LODGING = {
  height: 280,
  radius: 18,
  paddingX: 14,
  innerWidth: INNER_WIDTH,
  before: { paddingY: 16, gap: 6, optionsGap: 6, option: { width: OPTION_WIDTH, paddingX: 7, paddingY: 8, gap: 2, radius: 12 } },
  booked: { paddingY: 11, gap: 5 },
  // The Pine Hollow photo grows from its option tile into the booked hero.
  photo: {
    before: { left: 14 + 7, top: 16 + 27 + 6 + 8, width: OPTION_WIDTH - 2 * 7, height: 109, radius: 7 },
    booked: { left: 14, top: 11, width: INNER_WIDTH, height: 154, radius: 12 },
  },
  // Figma 39:3102 sits at (25, 20) from the card's outer edge.
  status: { left: 24, top: 19, width: 301 },
  bookedChip: { paddingX: 10, paddingY: 5 },
} as const;

// Empty days draw their icon at 42% (Figma's Before icons are the Booked ones inside an opacity group).
export const ITINERARY = { gap: 7, radius: 18, card: { height: 91, radius: 14, paddingTop: 12, paddingX: 9, gap: 5 }, dayGap: 5, icon: 21, iconEmptyOpacity: 0.42 } as const;
export const LIFT = { radius: 18, paddingX: 12, paddingY: 10 } as const;
export const PACKING = {
  radius: 18,
  paddingX: 10,
  paddingY: 2,
  gap: 9,
  checkbox: 20,
  checkIcon: 12,
  slot: { width: 48, height: 40 },
  // The owner's 40px avatar moves to the slot's left edge once the item is packed.
  owner: { before: 8, packed: 0 },
  other: { left: 16, top: 8 },
} as const;

// x is 129.5 in Figma; Chromium snaps a fractional `left`, so it is placed at 129 and shifted at paint time.
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

const asset = (name: string) => `assets/figma/space/assets/${name}`;
export const SKI_ASSETS = {
  musePenguin: asset('muse-penguin.png'),
  pineHollow: asset('ski-pine-hollow.png'),
  summitLodge: asset('ski-summit-lodge.png'),
  cedarPass: asset('ski-cedar-pass.png'),
  car: asset('ski-icon-car.svg'),
  snow: asset('ski-icon-snow.svg'),
  check: asset('checkbox-check.svg'),
} as const;
