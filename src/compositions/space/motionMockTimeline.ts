import { resolveEasing } from '../../engine/easing.js';
import type { Easing } from '../../engine/schema.js';
import { revealT } from '../thread/animation.js';

// Shared step clock for the 402x874 Figma motion mocks (173:4915, 173:5001, 173:5071). Starts and durations are
// seconds so timing holds at any fps; every step eases in and out so nothing pops on its first or last frame.
export interface MotionMockStep {
  start: number;
  duration: number;
  easing?: Easing;
}

const DEFAULT_EASING: Easing = 'easeInOutCubic';

function stepFrames(step: MotionMockStep, fps: number): { start: number; duration: number } {
  return { start: Math.round(step.start * fps), duration: Math.max(1, Math.round(step.duration * fps)) };
}

export function motionMockEndFrame<K extends string>(steps: Record<K, MotionMockStep>, fps: number): number {
  return Math.max(
    ...(Object.values(steps) as MotionMockStep[]).map((s) => {
      const f = stepFrames(s, fps);
      return f.start + f.duration;
    }),
  );
}

export function motionMockProgress<K extends string>(steps: Record<K, MotionMockStep>, frame: number, fps: number): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const key of Object.keys(steps) as K[]) {
    const step = steps[key];
    const f = stepFrames(step, fps);
    out[key] = resolveEasing(step.easing ?? DEFAULT_EASING)(revealT(frame, f.start, f.duration));
  }
  return out;
}

/** Every step settled: the finished Figma frame. */
export function motionMockSettled<K extends string>(steps: Record<K, MotionMockStep>): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const key of Object.keys(steps) as K[]) out[key] = 1;
  return out;
}
