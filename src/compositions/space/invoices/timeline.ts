import { resolveEasing } from '../../../engine/easing.js';
import type { Easing } from '../../../engine/schema.js';
import { revealT } from '../../thread/animation.js';

// Payoff on the space clock: the board opens in its Before state (39:2476), Approve is pressed, the follow-up
// card turns into "2 reminders sent", then the three status chips morph one after another to the After state
// (39:2501). The card and chips get 14-16 frames each at 24 fps, staggered. Seconds, so the timing holds at
// any fps.
export const INVOICES_STEPS = {
  press: { start: 8 / 24, duration: 8 / 24 },
  card: { start: 14 / 24, duration: 16 / 24 },
  chip1: { start: 28 / 24, duration: 14 / 24 },
  chip2: { start: 33 / 24, duration: 14 / 24 },
  chip4: { start: 38 / 24, duration: 14 / 24 },
} as const;

export type InvoicesStep = keyof typeof INVOICES_STEPS;
export type InvoicesState = 'before' | 'after';
export type InvoicesProgress = Record<InvoicesStep, number>;

// The press is linear (it shapes its own down-and-up curve); the reveals ease in and out.
const STEP_EASING: Record<InvoicesStep, Easing> = {
  press: 'linear',
  card: 'easeInOutCubic',
  chip1: 'easeInOutCubic',
  chip2: 'easeInOutCubic',
  chip4: 'easeInOutCubic',
};

function stepFrames(step: InvoicesStep, fps: number): { start: number; duration: number } {
  const s = INVOICES_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function invoicesEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(INVOICES_STEPS) as InvoicesStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function invoicesProgress(frame: number, fps: number): InvoicesProgress {
  const out = {} as InvoicesProgress;
  for (const step of Object.keys(INVOICES_STEPS) as InvoicesStep[]) {
    const f = stepFrames(step, fps);
    out[step] = resolveEasing(STEP_EASING[step])(revealT(frame, f.start, f.duration));
  }
  return out;
}

export const INVOICES_STATE_PROGRESS: Record<InvoicesState, InvoicesProgress> = {
  before: { press: 0, card: 0, chip1: 0, chip2: 0, chip4: 0 },
  after: { press: 1, card: 1, chip1: 1, chip2: 1, chip4: 1 },
};

// How far the Approve pill is pushed in: 0 → 1 → 0 across the press.
export function pressDepth(press: number): number {
  return press <= 0 || press >= 1 ? 0 : Math.sin(Math.PI * press);
}
