import type { CSSProperties } from 'react';

export const DASH_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const DC = {
  background: '#edf1f8',
  card: '#ffffff',
  divider: 'rgba(15, 23, 42, 0.08)',
  textPrimary: '#0f172a',
  textSecondary: 'rgba(15, 23, 42, 0.58)',
  white: '#ffffff',
  homeIndicator: '#0f172a',
  heroGradient: 'linear-gradient(148deg, #161458 0%, #2830a6 48%, #1d57e0 100%)',
  obsidianGradient: 'linear-gradient(158deg, #0b1020 0%, #121b35 56%, #0d152a 100%)',
  obsidianBorder: 'rgba(148, 163, 184, 0.18)',
  indigo: '#4338ca',
  indigoDeep: '#1e1b4b',
  indigoSoft: '#eef0ff',
  indigoBorder: 'rgba(67, 56, 202, 0.18)',
  indigoTileBg: 'linear-gradient(155deg, #e4e8ff 0%, #d2daff 100%)',
  emeraldTileBg: 'linear-gradient(155deg, #d8fbe5 0%, #bff4d4 100%)',
  emeraldDeep: '#053e2f',
  emeraldAccent: '#059669',
  emeraldGlow: '#34d399',
  cyanGlow: '#22d3ee',
  ringTrack: 'rgba(148, 163, 184, 0.18)',
  trendPill: { bg: 'rgba(16, 185, 129, 0.22)', text: '#6ee7b7', border: 'rgba(52, 211, 153, 0.52)' },
  heroChip: { bg: 'rgba(255, 255, 255, 0.16)', text: '#ffffff', border: 'rgba(255, 255, 255, 0.24)' },
  onTrack: { bg: '#e6f7ef', text: '#0d7a4e' },
  museBadge: { bg: '#4338ca', text: '#ffffff', border: 'rgba(67, 56, 202, 0.28)' },
  checkboxEmpty: '#e4e8f2',
  checkboxChecked: '#10b981',
  checkedRow: '#ecfdf5',
  memberL: { bg: '#e0e7ff', text: '#312e81' },
  memberK: { bg: '#d1fae5', text: '#065f46' },
  memberT: { bg: '#fef3c7', text: '#92400e' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

const OPSZ_CAP: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

export const DT = {
  heading: { ...font(31, 35, 700), letterSpacing: '-0.03em', ...OPSZ_CAP },
  eyebrow: { ...font(11, 14, 700), letterSpacing: '0.08em', textTransform: 'uppercase' as const },
  ringValue: { ...font(34, 38, 800), letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' as const },
  bentoStat: { ...font(40, 44, 800), letterSpacing: '-0.035em', fontVariantNumeric: 'tabular-nums' as const },
  sectionTitle: { ...font(16.5, 21, 700), letterSpacing: '-0.015em' },
  milestoneTitle: { ...font(15.5, 20, 600), letterSpacing: '-0.01em' },
  footnote: font(12, 16, 500),
  footnoteSemibold: font(12, 16, 600),
  badge: { ...font(11.5, 14, 700), fontVariantNumeric: 'tabular-nums' as const },
  trend: { ...font(13, 16, 700), fontVariantNumeric: 'tabular-nums' as const },
  initial24: font(11.5, 14, 700),
} as const satisfies Record<string, CSSProperties>;

export const SYMBOL_FONT = 'system-ui';
export const HERO_HEIGHT = 216;
export const CONTENT = { paddingX: 16, gap: 14, sectionGap: 8 } as const;
export const CHIP = { paddingX: 10, paddingY: 4, radius: 9999 } as const;
export const PERSON = { size: 26, border: 1.75, overlap: -6 } as const;
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;
