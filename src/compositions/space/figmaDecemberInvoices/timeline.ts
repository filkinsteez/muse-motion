import { resolveEasing } from '../../../engine/easing.js';
import type { Easing } from '../../../engine/schema.js';
import { revealT } from '../../thread/animation.js';

// Figma 161:3916 -> 161:3937 ("December invoices"):
// Staggered entrance (f0..38) with smooth 0% -> 64% SVG donut sweep (f10..34),
// followed by tactile CTA press (f68..74) -> morph to "✓ 2 reminders sent" + red-to-blue status cross-fades (f74..92).
export const FIGMA_INVOICES_STEPS = {
  navTitle: { start: 0 / 24, duration: 10 / 24 },
  collectionsCard: { start: 5 / 24, duration: 13 / 24 },
  donutSweep: { start: 10 / 24, duration: 24 / 24 },
  listHeader: { start: 12 / 24, duration: 8 / 24 },
  row1: { start: 14 / 24, duration: 10 / 24 },
  row2: { start: 17 / 24, duration: 10 / 24 },
  row3: { start: 20 / 24, duration: 10 / 24 },
  row4: { start: 23 / 24, duration: 10 / 24 },
  ctaEnter: { start: 26 / 24, duration: 10 / 24 },
  footerEnter: { start: 28 / 24, duration: 10 / 24 },
  ctaPress: { start: 68 / 24, duration: 6 / 24 },
  ctaMorph: { start: 74 / 24, duration: 12 / 24 },
  row1Morph: { start: 76 / 24, duration: 12 / 24 },
  row4Morph: { start: 79 / 24, duration: 12 / 24 },
  headerFooterMorph: { start: 80 / 24, duration: 12 / 24 },
} as const;

export type FigmaInvoicesStep = keyof typeof FIGMA_INVOICES_STEPS;
export type FigmaInvoicesProgress = Record<FigmaInvoicesStep, number>;

const STEP_EASING: Record<FigmaInvoicesStep, Easing> = {
  navTitle: 'easeOutCubic',
  collectionsCard: 'easeOutQuint',
  donutSweep: 'easeOutCubic',
  listHeader: 'easeOutCubic',
  row1: 'easeOutCubic',
  row2: 'easeOutCubic',
  row3: 'easeOutCubic',
  row4: 'easeOutCubic',
  ctaEnter: 'easeOutCubic',
  footerEnter: 'easeOutCubic',
  ctaPress: 'linear',
  ctaMorph: 'easeInOutCubic',
  row1Morph: 'easeInOutCubic',
  row4Morph: 'easeInOutCubic',
  headerFooterMorph: 'easeInOutCubic',
};

function stepFrames(step: FigmaInvoicesStep, fps: number): { start: number; duration: number } {
  const s = FIGMA_INVOICES_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function figmaDecemberInvoicesEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(FIGMA_INVOICES_STEPS) as FigmaInvoicesStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function figmaDecemberInvoicesProgress(frame: number, fps: number): FigmaInvoicesProgress {
  const out = {} as FigmaInvoicesProgress;
  for (const step of Object.keys(FIGMA_INVOICES_STEPS) as FigmaInvoicesStep[]) {
    const f = stepFrames(step, fps);
    out[step] = resolveEasing(STEP_EASING[step])(revealT(frame, f.start, f.duration));
  }
  return out;
}

export function ctaPressDepth(press: number): number {
  return press <= 0 || press >= 1 ? 0 : Math.sin(Math.PI * press);
}

export const FIGMA_INVOICES_STATIC_PROGRESS: FigmaInvoicesProgress = {
  navTitle: 1,
  collectionsCard: 1,
  donutSweep: 1,
  listHeader: 1,
  row1: 1,
  row2: 1,
  row3: 1,
  row4: 1,
  ctaEnter: 1,
  footerEnter: 1,
  ctaPress: 0,
  ctaMorph: 1,
  row1Morph: 1,
  row4Morph: 1,
  headerFooterMorph: 1,
};
