import { EASINGS } from '../../../engine/easing.js';
import { revealT } from '../../thread/animation.js';
import { span } from '../familyHub/timeline.js';

// Payoff on the space clock (at 24 fps):
// Phase 1 (f0..f44): Confirm lift tickets card settles (f0..f16), CTA button taps (f16..f22),
// morphs to emerald Booked ✓ with drawn check (f22..f36), holds cleanly (f36..f44).
// Phase 2 (f44..f92): Cross-fades into the Ski weekend Space (f44..f54), scrolls ~116px upward so
// Itinerary + Lift passes land dead-center (f54..f80), highlights Itinerary day badges (f66..f84)
// and pops the Lift passes Booked ✓ badge + drawn check (f72..f92).
export const SKI_LIFT_STEPS = {
  tap: { start: 16 / 24, duration: 6 / 24 },
  confirm: { start: 22 / 24, duration: 14 / 24 },
  openSpace: { start: 44 / 24, duration: 10 / 24 },
  scroll: { start: 54 / 24, duration: 26 / 24 },
  daysHighlight: { start: 66 / 24, duration: 18 / 24 },
  liftBadge: { start: 72 / 24, duration: 20 / 24 },
} as const;

/** Seconds on the space clock when the Booked ✓ confetti burst fires (~f25.08 at 24fps). */
export const CONFETTI_BURST_START_SEC = SKI_LIFT_STEPS.confirm.start + 0.22 * SKI_LIFT_STEPS.confirm.duration;

/** Continuous, unclamped seconds elapsed since the confetti burst triggered (negative before trigger). */
export function confettiElapsedSeconds(frame: number, fps: number): number {
  return frame / fps - CONFETTI_BURST_START_SEC;
}

export type SkiLiftStep = keyof typeof SKI_LIFT_STEPS;
export type SkiLiftState = 'confirm' | 'booked' | 'space';
export type SkiLiftProgress = Record<SkiLiftStep, number>;
export const SKI_LIFT_STATES: readonly SkiLiftState[] = ['confirm', 'booked', 'space'];

function stepFrames(step: SkiLiftStep, fps: number): { start: number; duration: number } {
  const s = SKI_LIFT_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function skiLiftTicketsEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(SKI_LIFT_STEPS) as SkiLiftStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function skiLiftTicketsProgress(frame: number, fps: number): SkiLiftProgress {
  const out = {} as SkiLiftProgress;
  for (const step of Object.keys(SKI_LIFT_STEPS) as SkiLiftStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

/** Eased sub-range [from, to] of a step's linear progress. */
export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

/** Smooth 0 -> 1 -> 0 press curve across the tap window. */
export function tapDepth(tap: number): number {
  return tap <= 0 || tap >= 1 ? 0 : Math.sin(Math.PI * tap);
}

export const SKI_LIFT_STATE_PROGRESS: Record<SkiLiftState, SkiLiftProgress> = {
  confirm: { tap: 0, confirm: 0, openSpace: 0, scroll: 0, daysHighlight: 0, liftBadge: 0 },
  booked: { tap: 1, confirm: 1, openSpace: 0, scroll: 0, daysHighlight: 0, liftBadge: 0 },
  space: { tap: 1, confirm: 1, openSpace: 1, scroll: 1, daysHighlight: 1, liftBadge: 1 },
};

export function isSkiLiftState(value: unknown): value is SkiLiftState {
  return typeof value === 'string' && (SKI_LIFT_STATES as readonly string[]).includes(value);
}
