import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, Page 1: 39:2320 "Family hub · Before", 39:2346 "· After",
// 39:2372 "· Reaction" (393x852). All three share one layout; only the values below change.
export const FAMILY_HUB_FIGMA = {
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  before: '39:2320',
  after: '39:2346',
  reaction: '39:2372',
} as const;

export const FAMILY_HUB_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const C = {
  background: '#f8faf9',
  card: '#ffffff',
  divider: 'rgba(0, 0, 0, 0.1)',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  eyebrow: '#515962',
  white: '#ffffff',
  homeIndicator: '#111112',
  checkboxEmpty: '#eeeff0',
  checkboxChecked: '#0064d4',
  heartChip: '#f3f4f5',
  heartChipReacted: '#e7f0ff',
  reactionCount: '#0866ff',
  dayActive: '#28292b',
  maya: { bg: '#e6dfff', text: '#4a31b5' },
  dan: { bg: '#cfefe7', text: '#0a5e50' },
  cardBorderBefore: 'rgba(0, 0, 0, 0.1)',
  cardBorderAfter: 'rgba(8, 102, 255, 0.16)',
  tileBefore: { bg: '#fff3de', text: '#765219' },
  tileAfter: { bg: '#e4eeff', text: '#124eae' },
  unassigned: { bg: '#fff8eb', border: 'rgba(170, 118, 29, 0.75)', mark: '#ffe9be', markText: '#80520a', text: '#6b460a' },
  assigned: { bg: '#e8f1ff', text: '#113975' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

export const T = {
  heading: font(32, 38, 600),
  subheadMedium: font(15, 20, 500),
  subhead: font(15, 20, 400),
  footnote: font(13, 18, 400),
  footnoteMedium: font(13, 18, 500),
  footnoteSemibold: font(13, 18, 600),
  body: font(17, 22, 600),
  time: font(36, 41, 600),
  assignment: font(23, 28, 600),
  unassignedMark: font(25, 30, 600),
  initial24: font(11, 14, 600),
  initial40: font(17, 22, 600),
} as const;

export const NAV_HEIGHT = 114;
export const CONTENT = { paddingX: 20, gap: 20, sectionGap: 6, headingGap: 5 } as const;
// x is 129.5 in Figma; Chromium snaps a fractional `left`, so it is placed at 129 and shifted at paint time.
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

export const PICKUP_CARD = { radius: 18, paddingX: 14, paddingY: 24, gap: 10 } as const;
// Figma floors the offset of children centred in a fixed-height box where CSS keeps the half pixel, and
// Chromium snaps fractional flex offsets to whole px, so the date tile and checklist row contents are
// nudged up by half a pixel at paint time instead.
export const CENTERED_NUDGE = 'translateY(-0.5px)';
export const DATE_TILE = { width: 52, height: 57, radius: 12 } as const;
// Chromium sets 25/30 Optimistic AI VF text ~1px higher than Figma (measured on the "?" mark).
export const UNASSIGNED_MARK_SHIFT = 1;
// The Before block has a 1px dashed border and the After block has none, so the slot is 2px taller
// before the swap and everything below it rises 2px.
export const ASSIGNMENT = { radius: 14, paddingX: 9, paddingY: 12, gap: 9, beforeHeight: 66, afterHeight: 64, mark: 40 } as const;

export const DAY_CELL = { width: 44, radius: 16, paddingY: 8 } as const;
export const DOTS = { width: 24, height: 6 } as const;
// Days with a visible dot in the Figma week strip (Mon, Wed, Sat) and the pickup day (Thu).
export const EVENT_DAYS: readonly number[] = [0, 2, 5];
export const PICKUP_DAY = 3;

export const CHECKLIST = { radius: 18, rowHeight: 49, paddingX: 16, paddingY: 3, gap: 12, checkbox: 20, checkIcon: 12 } as const;
// Figma strikes through the middle of the x-height with a ~1px line; Chromium's line-through sits ~1.4px
// higher and can't be moved, so the strike is a 1px line at Figma's measured offset in the 20px line box.
// Drawn in the opaque on-white equivalent of the secondary text colour so glyph overlaps don't darken.
export const STRIKE = { top: 11.4, thickness: 1, color: '#696b6e' } as const;

// Activity card content heights: Before = row 32 + padding 10x2; After = row 48 + padding 6x2.
export const ACTIVITY = {
  radius: 18,
  paddingX: 12,
  before: { paddingY: 10, rowPaddingY: 7, height: 52 },
  after: { paddingY: 6, rowPaddingY: 8, height: 60 },
} as const;

// Heart reaction chip: After (39:2823) is 38x32 with an outline heart; Reaction (39:2969) is 50x32 with a
// filled heart and the count "1" (colours sampled from the Figma render).
export const HEART_CHIP = { paddingX: 10, paddingY: 7, radius: 30, icon: 18, countGap: 5, widthAfter: 38, widthReacted: 50 } as const;

export const MUSE_PAIR = { size: 20, overlap: -6, border: 1.5 } as const;
export const PERSON = { size24: 24, size40: 40, overlap: -5 } as const;

const asset = (name: string) => `assets/figma/space/assets/${name}`;
export const FH_ASSETS = {
  museJollybot: 'assets/figma/space/avatar-jollybot-space.png',
  museFox: asset('muse-fox.png'),
  dotsTileBefore: asset('dots-tile-before.svg'),
  dotsTileAfter: asset('dots-tile-after.svg'),
  dotsDayEvent: asset('dots-day-event.svg'),
  dotsDayEmpty: asset('dots-day-empty.svg'),
  dotsThuBefore: asset('dots-thu-before.svg'),
  dotsThuAfter: asset('dots-thu-after.svg'),
  assignedCheck: asset('assigned-check.svg'),
  checkboxCheck: asset('checkbox-check.svg'),
  heartOutline: asset('heart-outline.svg'),
  heartFilled: asset('heart-filled.svg'),
} as const;
