import { EASINGS } from '../../../engine/easing.js';
import { revealT } from '../../thread/animation.js';
import { span } from '../familyHub/timeline.js';

// Weekly Meal Planner Space clock (seconds):
// Opens on Tonight's Dinner + This Week + Grocery List, smoothly checks off 2 ready ingredients,
// pops the "Added by Muse" badge, and highlights the newly synced Taco Tuesday ingredients.
export const MEAL_PLANNER_STEPS = {
  groceryCheck1: { start: 8 / 24, duration: 14 / 24 },
  groceryCheck2: { start: 20 / 24, duration: 14 / 24 },
  museBadge: { start: 30 / 24, duration: 14 / 24 },
  addedItem: { start: 36 / 24, duration: 16 / 24 },
} as const;

export type MealPlannerStep = keyof typeof MEAL_PLANNER_STEPS;
export type MealPlannerState = 'before' | 'synced';
export type MealPlannerProgress = Record<MealPlannerStep, number>;

function stepFrames(step: MealPlannerStep, fps: number): { start: number; duration: number } {
  const s = MEAL_PLANNER_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function mealPlannerEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(MEAL_PLANNER_STEPS) as MealPlannerStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function mealPlannerProgress(frame: number, fps: number): MealPlannerProgress {
  const out = {} as MealPlannerProgress;
  for (const step of Object.keys(MEAL_PLANNER_STEPS) as MealPlannerStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

export const MEAL_PLANNER_STATE_PROGRESS: Record<MealPlannerState, MealPlannerProgress> = {
  before: { groceryCheck1: 0, groceryCheck2: 0, museBadge: 0, addedItem: 0 },
  synced: { groceryCheck1: 1, groceryCheck2: 1, museBadge: 1, addedItem: 1 },
};
