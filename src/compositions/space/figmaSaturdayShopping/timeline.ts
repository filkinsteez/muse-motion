import { resolveEasing } from '../../../engine/easing.js';
import type { Easing } from '../../../engine/schema.js';
import { revealT } from '../../thread/animation.js';

// Figma 161:1601 -> 161:1622 ("Saturday shopping"):
// Staggered entrance (f0..36) followed by live Tomatoes basket check-off payoff (f52..74):
// soft sky-blue highlight, blue checkbox pop + DrawnCheck, left-to-right strikethrough wipe,
// subtitle morph, counter tick (1 of 5 -> 2 of 5), and footer cross-glide.
export const FIGMA_SHOPPING_STEPS = {
  navTitle: { start: 0 / 24, duration: 10 / 24 },
  heroCard: { start: 5 / 24, duration: 13 / 24 },
  listHeader: { start: 10 / 24, duration: 8 / 24 },
  row1: { start: 12 / 24, duration: 10 / 24 },
  row2: { start: 15 / 24, duration: 10 / 24 },
  row3: { start: 18 / 24, duration: 10 / 24 },
  row4: { start: 21 / 24, duration: 10 / 24 },
  row5: { start: 24 / 24, duration: 10 / 24 },
  footer: { start: 26 / 24, duration: 10 / 24 },
  tomatoHighlight: { start: 52 / 24, duration: 10 / 24 },
  tomatoCheck: { start: 54 / 24, duration: 12 / 24 },
  tomatoStrike: { start: 56 / 24, duration: 10 / 24 },
  footerSwap: { start: 60 / 24, duration: 14 / 24 },
} as const;

export type FigmaShoppingStep = keyof typeof FIGMA_SHOPPING_STEPS;
export type FigmaShoppingProgress = Record<FigmaShoppingStep, number>;

const STEP_EASING: Record<FigmaShoppingStep, Easing> = {
  navTitle: 'easeOutCubic',
  heroCard: 'easeOutQuint',
  listHeader: 'easeOutCubic',
  row1: 'easeOutCubic',
  row2: 'easeOutCubic',
  row3: 'easeOutCubic',
  row4: 'easeOutCubic',
  row5: 'easeOutCubic',
  footer: 'easeOutCubic',
  tomatoHighlight: 'easeOutCubic',
  tomatoCheck: 'linear',
  tomatoStrike: 'easeOutCubic',
  footerSwap: 'easeInOutCubic',
};

function stepFrames(step: FigmaShoppingStep, fps: number): { start: number; duration: number } {
  const s = FIGMA_SHOPPING_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function figmaSaturdayShoppingEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(FIGMA_SHOPPING_STEPS) as FigmaShoppingStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function figmaSaturdayShoppingProgress(frame: number, fps: number): FigmaShoppingProgress {
  const out = {} as FigmaShoppingProgress;
  for (const step of Object.keys(FIGMA_SHOPPING_STEPS) as FigmaShoppingStep[]) {
    const f = stepFrames(step, fps);
    out[step] = resolveEasing(STEP_EASING[step])(revealT(frame, f.start, f.duration));
  }
  return out;
}

export const FIGMA_SHOPPING_STATIC_PROGRESS: FigmaShoppingProgress = {
  navTitle: 1,
  heroCard: 1,
  listHeader: 1,
  row1: 1,
  row2: 1,
  row3: 1,
  row4: 1,
  row5: 1,
  footer: 1,
  tomatoHighlight: 1,
  tomatoCheck: 1,
  tomatoStrike: 1,
  footerSwap: 1,
};
