import { EASINGS } from '../../../engine/easing.js';
import { revealT } from '../../thread/animation.js';
import { span } from '../familyHub/timeline.js';

// Payoff on the space clock: the board opens on three lodging options (39:2398), Pine Hollow grows into the
// booked cabin while the itinerary days fill in one after another (39:2424), then Goggles is checked off
// (39:2450). Seconds, so the timing holds at any fps. Progress is linear; each phase within a step eases on
// its own (`phase`), so overlapping phases start and land softly.
export const SKI_STEPS = {
  book: { start: 6 / 24, duration: 18 / 24 },
  day1: { start: 20 / 24, duration: 12 / 24 },
  day2: { start: 23 / 24, duration: 12 / 24 },
  day3: { start: 26 / 24, duration: 12 / 24 },
  pack: { start: 40 / 24, duration: 14 / 24 },
} as const;

export type SkiStep = keyof typeof SKI_STEPS;
export type SkiState = 'before' | 'booked' | 'packing';
export type SkiProgress = Record<SkiStep, number>;
export const SKI_STATES: readonly SkiState[] = ['before', 'booked', 'packing'];

function stepFrames(step: SkiStep, fps: number): { start: number; duration: number } {
  const s = SKI_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function skiWeekendEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(SKI_STEPS) as SkiStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function skiWeekendProgress(frame: number, fps: number): SkiProgress {
  const out = {} as SkiProgress;
  for (const step of Object.keys(SKI_STEPS) as SkiStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

// Eased sub-range [from, to] of a step's linear progress.
export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

export const SKI_STATE_PROGRESS: Record<SkiState, SkiProgress> = {
  before: { book: 0, day1: 0, day2: 0, day3: 0, pack: 0 },
  booked: { book: 1, day1: 1, day2: 1, day3: 1, pack: 0 },
  packing: { book: 1, day1: 1, day2: 1, day3: 1, pack: 1 },
};

export function isSkiState(value: unknown): value is SkiState {
  return typeof value === 'string' && (SKI_STATES as readonly string[]).includes(value);
}
