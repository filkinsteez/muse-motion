import type { CSSProperties } from 'react';

export const GIRLS_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const GC = {
  background: '#eef4ef',
  card: '#ffffff',
  divider: 'rgba(16, 36, 22, 0.08)',
  textPrimary: '#102116',
  textSecondary: 'rgba(16, 33, 22, 0.6)',
  white: '#ffffff',
  homeIndicator: '#102116',
  heroScrim:
    'linear-gradient(to top, rgba(9, 20, 14, 0.92) 0%, rgba(9, 20, 14, 0.56) 46%, rgba(9, 20, 14, 0.08) 80%, rgba(9, 20, 14, 0) 100%)',
  statTileBg: 'linear-gradient(155deg, #13291d 0%, #1c3b29 100%)',
  statTileBorder: 'rgba(134, 239, 172, 0.16)',
  statEyebrow: '#86efac',
  heroChip: { bg: 'rgba(255, 255, 255, 0.18)', text: '#ffffff', border: 'rgba(255, 255, 255, 0.28)' },
  booked: { bg: '#16a34a', text: '#ffffff' },
  museBadge: { bg: '#166534', text: '#ffffff', border: 'rgba(22, 101, 52, 0.28)' },
  countPill: { bg: '#e1ece3', text: '#245233' },
  hikesBorder: 'rgba(22, 101, 52, 0.24)',
  checkboxEmpty: '#e6ece7',
  checkboxChecked: '#1f7a44',
  checkedRow: '#ebf7ef',
  memberA: { bg: '#dceee0', text: '#1f4a2a' },
  memberB: { bg: '#f6e1ec', text: '#75234d' },
  memberC: { bg: '#ffebc0', text: '#734d00' },
  tagScenic: { bg: '#dcfce7', text: '#166534' },
  tagPopular: { bg: '#dbeafe', text: '#1d4ed8' },
  tagSunset: { bg: '#fef3c7', text: '#b45309' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

const OPSZ_CAP: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

export const GT = {
  heading: { ...font(26.5, 30, 700), letterSpacing: '-0.03em', ...OPSZ_CAP },
  statEyebrow: { ...font(9.5, 12, 700), letterSpacing: '0.08em', textTransform: 'uppercase' as const },
  statValue: { ...font(13.5, 17, 700), letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' as const },
  sectionTitle: { ...font(16, 20, 700), letterSpacing: '-0.015em' },
  body: { ...font(14.5, 18, 600), letterSpacing: '-0.01em' },
  subheadMedium: font(14, 18, 500),
  footnote: font(12, 16, 500),
  footnoteSemibold: font(12, 16, 600),
  badge: font(11.5, 14, 700),
  initial24: font(11, 14, 700),
} as const satisfies Record<string, CSSProperties>;

export const SYMBOL_FONT = 'system-ui';
export const HERO_HEIGHT = 316;
export const CONTENT = { paddingX: 16, gap: 12, sectionGap: 7 } as const;
export const CHIP = { paddingX: 10, paddingY: 4, radius: 9999 } as const;
export const PERSON = { size: 25, border: 1.75, overlap: -6 } as const;
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

export const GIRLS_ASSETS = {
  cabin: 'assets/figma/space/assets/girls-cabin.png',
  fallbackCabin: 'assets/figma/space/assets/ski-pine-hollow.png',
} as const;
