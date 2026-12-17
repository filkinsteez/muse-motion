import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from './animation';
import { FIGMA_GROCERY_STEPS } from './figmaFamilyGrocery/timeline';
import { FIGMA_MARATHON_STEPS } from './figmaMarathonTraining/timeline';
import { FIGMA_CAMPAIGN_STEPS } from './figmaQ4Campaign/timeline';
import { motionMockEndFrame, motionMockProgress, motionMockSettled, type MotionMockStep } from './motionMockTimeline';
import type { SpaceId } from './spaces';

const TIMELINES: Array<[SpaceId, Record<string, MotionMockStep>, number]> = [
  ['figma-family-grocery', FIGMA_GROCERY_STEPS, 66],
  ['figma-marathon-training', FIGMA_MARATHON_STEPS, 56],
  ['figma-q4-campaign', FIGMA_CAMPAIGN_STEPS, 74],
];

describe('motion mock timelines', () => {
  it.each(TIMELINES)('%s lands its payoff on the expected frame and keeps the timing in seconds', (space, steps, end) => {
    expect(spaceBuildEndFrame(space, 24)).toBe(end);
    expect(motionMockEndFrame(steps, 24)).toBe(end);
    expect(Math.abs(spaceBuildEndFrame(space, 60) / 60 - end / 24)).toBeLessThan(0.05);
  });

  it.each(TIMELINES)('%s eases every step in and out with no pops at 24 fps', (_space, steps, end) => {
    const keys = Object.keys(steps);
    const firstMoving: Record<string, number> = {};
    const lastMoving: Record<string, number> = {};
    let prev = motionMockProgress(steps, -1, 24);
    for (let frame = 0; frame <= end; frame++) {
      const cur = motionMockProgress(steps, frame, 24);
      for (const key of keys) {
        const delta = cur[key] - prev[key];
        expect(delta).toBeGreaterThanOrEqual(0);
        expect(delta).toBeLessThanOrEqual(0.25);
        if (cur[key] > 0 && cur[key] < 1) {
          firstMoving[key] ??= cur[key];
          lastMoving[key] = cur[key];
        }
      }
      prev = cur;
    }
    for (const key of keys) {
      expect(firstMoving[key]).toBeLessThan(0.02);
      expect(lastMoving[key]).toBeGreaterThan(0.98);
    }
    expect(motionMockProgress(steps, end, 24)).toEqual(motionMockSettled(steps));
  });
});
