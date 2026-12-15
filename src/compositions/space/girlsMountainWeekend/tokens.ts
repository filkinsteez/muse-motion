import type { CSSProperties } from 'react';

export const GIRLS_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const GC = {
  background: '#f8faf9',
  card: '#ffffff',
  divider: 'rgba(0, 0, 0, 0.08)',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  white: '#ffffff',
  homeIndicator: '#111112',
  dateChip: '#edeff0',
  chipText: '#444a53',
  booked: { bg: '#e7f5ec', text: '#236440' },
  museBadge: { bg: '#e3f0e5', text: '#265432', border: 'rgba(38, 84, 50, 0.16)' },
  hikesBorder: 'rgba(38, 84, 50, 0.22)',
  checkboxEmpty: '#eeeff0',
  checkboxChecked: '#2c6b3f',
  checkedRow: '#eff8f1',
  memberA: { bg: '#dceee0', text: '#1f4a2a' },
  memberB: { bg: '#f6e1ec', text: '#75234d' },
  memberC: { bg: '#ffebc0', text: '#734d00' },
  tagScenic: { bg: '#e7f5ec', text: '#236440' },
  tagPopular: { bg: '#e8f1ff', text: '#0866ff' },
  tagSunset: { bg: '#fff2dc', text: '#995400' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

const OPSZ_CAP: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

export const GT = {
  heading: { ...font(26, 31, 600), letterSpacing: '-0.02em', ...OPSZ_CAP },
  cardTitle: font(17, 21, 600),
  sectionTitle: font(16, 20, 600),
  body: font(15, 19, 500),
  subhead: font(14, 18, 400),
  subheadMedium: font(14, 18, 500),
  footnote: font(12.5, 17, 400),
  footnoteSemibold: font(12.5, 17, 600),
  badge: font(11.5, 15, 600),
  initial24: font(11, 14, 600),
} as const satisfies Record<string, CSSProperties>;

export const SYMBOL_FONT = 'system-ui';
export const NAV_HEIGHT = 112;
export const CONTENT = { paddingX: 20, gap: 14, headingGap: 6, sectionGap: 6 } as const;
export const CHIP = { paddingX: 9, paddingY: 3.5, radius: 9999 } as const;
export const PERSON = { size: 24, border: 1.5, overlap: -5 } as const;
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

export const GIRLS_ASSETS = {
  cabin: 'assets/figma/space/assets/girls-cabin.png',
  fallbackCabin: 'assets/figma/space/assets/ski-pine-hollow.png',
} as const;
