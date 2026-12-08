import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, Page 1: 39:2476 "December invoices · Before" and 39:2501 "· After"
// (393x852). Both share one layout; only the follow-up card, three status chips and one meta change.
export const INVOICES_FIGMA = {
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  before: '39:2476',
  after: '39:2501',
} as const;

export const INVOICES_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const IC = {
  background: '#f8faf9',
  card: '#ffffff',
  divider: 'rgba(0, 0, 0, 0.1)',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  white: '#ffffff',
  homeIndicator: '#111112',
  lena: { bg: '#ffebc0', text: '#734d00' },
  marcus: { bg: '#d9e5f7', text: '#284673' },
  approvalBorder: 'rgba(8, 102, 255, 0.16)',
  approvalSent: '#e8f1ff',
  markBefore: '#e8f1ff',
  markAfter: '#0866ff',
  markText: '#0866ff',
  approve: '#0866ff',
  // Pressed Approve: the fill darkened ~15% (an interaction state, not in the frames).
  approvePressed: '#0757d9',
  sentHeadline: '#143f84',
  sentMeta: '#315b97',
  ringValue: '#132d4d',
  collectedLabel: '#294869',
  metricMuted: '#515962',
  metricDivider: '#e7edf4',
} as const;

export type ChipTone = 'destructive' | 'success' | 'blue' | 'neutral';
// Tinted chips lay the tone at 10% opacity under the text; the neutral chip is a flat secondary fill.
export const CHIP_TONES: Record<ChipTone, { tint?: string; fill?: string; text: string }> = {
  destructive: { tint: '#c01f37', text: '#cf263e' },
  success: { tint: '#008200', text: '#008d00' },
  blue: { tint: '#0064d4', text: '#0064d4' },
  neutral: { fill: '#f3f4f5', text: 'rgba(0, 4, 9, 0.59)' },
};

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

export const IT = {
  heading: font(32, 38, 600),
  subheadMedium: font(15, 20, 500),
  subheadSemibold: font(15, 20, 600),
  footnote: font(13, 18, 400),
  footnoteMedium: font(13, 18, 500),
  sectionTitle: font(17, 22, 600),
  bodyMedium: font(17, 22, 500),
  bodySemibold: font(17, 22, 600),
  markCount: font(26, 31, 600),
  headline: font(27, 33, 600),
  ringValue: font(26, 32, 600),
  metric: font(24, 29, 600),
  initial24: font(11, 14, 600),
} as const;

export const NAV_HEIGHT = 114;
export const CONTENT = { paddingX: 20, gap: 12, headingGap: 5, sectionGap: 6 } as const;

// Before: white card, py 8, a 43px count tile, then the Approve pill (113px tall with its 1px border).
// After: blue card, py 24, a 60px check tile (110px). Everything below rises 3px with the swap.
export const APPROVAL = {
  radius: 18,
  paddingX: 13,
  before: { paddingY: 8, gap: 8, mark: 43, height: 113 },
  after: { paddingY: 24, gap: 7, mark: 60, height: 110 },
  markRadius: 13,
  rowGap: 9,
  button: { height: 44, paddingX: 16 },
  check: 29,
} as const;

export const COLLECTIONS = { radius: 18, paddingX: 14, paddingY: 20, gap: 18, ring: 102, totalsGap: 4 } as const;
// The collected-share arc's export box sits at (13.973, 0.38) in the 102px ring (Figma 48:810 plus its
// stroke insets); the percentage label is placed absolutely, as in Figma.
export const RING = { share: { left: 13.973, top: 0.38, width: 88.0216, height: 101.618 }, label: { left: 24, top: 35 } } as const;

export const LIST = { radius: 18, rowPaddingX: 16, rowPaddingY: 8, rowGap: 4, followUpGap: 8 } as const;
export const CHIP = { paddingLeft: 10, paddingRight: 12, paddingY: 4 } as const;
export const PERSON = { size: 24, border: 1.5, overlap: -5 } as const;

// x is 129.5 in Figma; Chromium snaps a fractional `left`, so it is placed at 129 and shifted at paint time.
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

const asset = (name: string) => `assets/figma/space/assets/${name}`;
export const INVOICE_ASSETS = {
  museRobot: asset('muse-robot.png'),
  sentCheck: asset('invoices-sent-check.svg'),
  goalTrack: asset('invoices-goal-track.svg'),
  collectedShare: asset('invoices-collected-share.svg'),
} as const;
