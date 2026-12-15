import { EASINGS } from '../../../engine/easing.js';
import { revealT } from '../../thread/animation.js';
import { span } from '../familyHub/timeline.js';

// Girls' Mountain Weekend 2027 Space clock (seconds):
// Opens settled on Cabin Booked + Grocery List; Grocery item 1 checks off crisply, then Muse smoothly adds
// the brand-new Hikes module with 3 staggered curated trails.
export const GIRLS_STEPS = {
  groceryCheck: { start: 8 / 24, duration: 14 / 24 },
  hikesCard: { start: 22 / 24, duration: 18 / 24 },
  hike1: { start: 34 / 24, duration: 12 / 24 },
  hike2: { start: 44 / 24, duration: 12 / 24 },
  hike3: { start: 54 / 24, duration: 12 / 24 },
} as const;

export type GirlsStep = keyof typeof GIRLS_STEPS;
export type GirlsState = 'before' | 'hikes-added';
export type GirlsProgress = Record<GirlsStep, number>;

function stepFrames(step: GirlsStep, fps: number): { start: number; duration: number } {
  const s = GIRLS_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function girlsMountainWeekendEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(GIRLS_STEPS) as GirlsStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function girlsMountainWeekendProgress(frame: number, fps: number): GirlsProgress {
  const out = {} as GirlsProgress;
  for (const step of Object.keys(GIRLS_STEPS) as GirlsStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

export const GIRLS_STATE_PROGRESS: Record<GirlsState, GirlsProgress> = {
  before: { groceryCheck: 0, hikesCard: 0, hike1: 0, hike2: 0, hike3: 0 },
  'hikes-added': { groceryCheck: 1, hikesCard: 1, hike1: 1, hike2: 1, hike3: 1 },
};
