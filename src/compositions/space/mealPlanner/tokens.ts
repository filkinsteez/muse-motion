import type { CSSProperties } from 'react';

export const MEAL_SCREEN = { width: 393, height: 852, radius: 52 } as const;

export const MEAL_ASSETS = {
  salmonHero: 'assets/figma/space/assets/meal-salmon-hero.png',
  tacosThumb: 'assets/figma/space/assets/meal-tacos-thumb.png',
  pastaThumb: 'assets/figma/space/assets/meal-pasta-thumb.png',
} as const;

export const MC = {
  background: '#f5f0e8',
  card: '#ffffff',
  divider: 'rgba(28, 25, 23, 0.08)',
  textPrimary: '#171411',
  textSecondary: 'rgba(23, 20, 17, 0.6)',
  white: '#ffffff',
  homeIndicator: '#171411',
  heroFallback: 'linear-gradient(148deg, #742a14 0%, #b85426 48%, #dc8a39 100%)',
  tacosFallback: 'linear-gradient(150deg, #8c2d12 0%, #cf6917 55%, #ebb038 100%)',
  pastaFallback: 'linear-gradient(150deg, #1b5634 0%, #2f7d4e 55%, #65ae74 100%)',
  heroScrim:
    'linear-gradient(to top, rgba(16, 10, 6, 0.9) 0%, rgba(16, 10, 6, 0.54) 48%, rgba(16, 10, 6, 0.08) 82%, rgba(16, 10, 6, 0) 100%)',
  cardScrim:
    'linear-gradient(to top, rgba(16, 10, 6, 0.88) 0%, rgba(16, 10, 6, 0.42) 52%, rgba(16, 10, 6, 0) 100%)',
  ready: { bg: '#16a34a', text: '#ffffff' },
  tonightPill: { bg: 'rgba(255, 248, 238, 0.2)', text: '#ffffff', border: 'rgba(255, 255, 255, 0.34)' },
  heroChip: { bg: 'rgba(255, 255, 255, 0.16)', text: '#ffffff', border: 'rgba(255, 255, 255, 0.24)' },
  museBadge: { bg: '#1e6b3f', text: '#ffffff', border: 'rgba(30, 107, 63, 0.28)' },
  weekBadge: { bg: '#ede5d8', text: '#6e4c2a' },
  groceryBorder: 'rgba(30, 107, 63, 0.18)',
  checkboxEmpty: '#ebe7df',
  checkboxChecked: '#1f7a44',
  checkedRow: '#edf8f1',
  memberS: { bg: '#dceee0', text: '#1a4c2a' },
  memberE: { bg: '#ffebc0', text: '#734d00' },
  memberM: { bg: '#f6e1ec', text: '#75234d' },
  dayTue: { bg: 'rgba(255, 241, 214, 0.94)', text: '#8f4b00' },
  dayWed: { bg: 'rgba(229, 247, 234, 0.94)', text: '#1a5b35' },
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

const OPSZ_CAP: CSSProperties = { fontVariationSettings: '"DRKM" 0, "opsz" 24' };

export const MT = {
  heading: { ...font(29, 33, 700), letterSpacing: '-0.03em', ...OPSZ_CAP },
  recipeTitle: { ...font(15.5, 19, 700), letterSpacing: '-0.025em' },
  sectionTitle: { ...font(16.5, 21, 700), letterSpacing: '-0.015em' },
  groceryTitle: { ...font(15, 19, 600), letterSpacing: '-0.01em' },
  footnote: font(12, 16, 500),
  footnoteSemibold: font(12, 16, 600),
  badge: { ...font(11.5, 14, 700), fontVariantNumeric: 'tabular-nums' as const },
  dayPill: { ...font(11, 14, 800), letterSpacing: '0.04em' },
  initial24: font(11.5, 14, 700),
} as const satisfies Record<string, CSSProperties>;

export const SYMBOL_FONT = 'system-ui';
export const HERO_HEIGHT = 322;
export const RECIPE_CARD_HEIGHT = 220;
export const CONTENT = { paddingX: 16, gap: 14, sectionGap: 8 } as const;
export const CHIP = { paddingX: 10, paddingY: 4, radius: 9999 } as const;
export const PERSON = { size: 26, border: 1.75, overlap: -6 } as const;
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;
