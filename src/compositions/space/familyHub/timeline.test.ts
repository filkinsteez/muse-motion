import { describe, expect, it } from 'vitest';
import { buildEndFrame, spaceBuildEndFrame } from '../animation';
import { FAMILY_HUB_STEPS, familyHubEndFrame, familyHubProgress, mixColor, span, STATE_PROGRESS } from './timeline';

describe('familyHubProgress', () => {
  it('holds the Before state until the first step and lands on the Reaction state', () => {
    expect(familyHubProgress(-30, 24)).toEqual(STATE_PROGRESS.before);
    expect(familyHubProgress(5, 24)).toEqual(STATE_PROGRESS.before);
    expect(familyHubProgress(familyHubEndFrame(24), 24)).toEqual(STATE_PROGRESS.reaction);
    expect(familyHubProgress(10_000, 24)).toEqual(STATE_PROGRESS.reaction);
  });

  it('reaches the After state (everything but the reaction) between the activity and reaction steps', () => {
    const between = Math.round(FAMILY_HUB_STEPS.reaction.start * 24) - 1;
    expect(familyHubProgress(between, 24)).toEqual(STATE_PROGRESS.after);
  });

  it('runs the steps in story order, staggered, never going backwards', () => {
    const order = ['assign', 'todo', 'activity', 'reaction'] as const;
    for (let i = 1; i < order.length; i++) {
      const prev = FAMILY_HUB_STEPS[order[i - 1]];
      expect(FAMILY_HUB_STEPS[order[i]].start).toBeGreaterThan(prev.start);
      expect(FAMILY_HUB_STEPS[order[i]].duration * 24).toBeGreaterThanOrEqual(12);
    }
    const { activity, reaction } = FAMILY_HUB_STEPS;
    expect(reaction.start).toBeGreaterThanOrEqual(activity.start + activity.duration);
    let last = familyHubProgress(-1, 24);
    for (let f = 0; f <= familyHubEndFrame(24); f++) {
      const p = familyHubProgress(f, 24);
      for (const k of order) expect(p[k]).toBeGreaterThanOrEqual(last[k]);
      last = p;
    }
  });

  it('keeps its timing in seconds across frame rates', () => {
    expect(familyHubEndFrame(24)).toBe(56);
    for (const fps of [25, 30, 60]) expect(Math.abs(familyHubEndFrame(fps) / fps - 56 / 24)).toBeLessThan(0.05);
  });

  it('reports a design-aware build end for validation', () => {
    expect(spaceBuildEndFrame('family-hub', 24)).toBe(familyHubEndFrame(24));
    expect(spaceBuildEndFrame('field-notebook', 24)).toBe(buildEndFrame(24));
  });
});

describe('colour and range helpers', () => {
  it('mixColor is exact at the Figma endpoints', () => {
    expect(mixColor('#fff3de', '#e4eeff', 0)).toBe('#fff3de');
    expect(mixColor('#fff3de', '#e4eeff', 1)).toBe('#e4eeff');
    expect(mixColor('rgba(0, 0, 0, 0.1)', 'rgba(8, 102, 255, 0.16)', 0.5)).toBe('rgba(4, 51, 128, 0.13)');
  });

  it('span maps a sub-range of a step to 0..1', () => {
    expect(span(0.2, 0.3, 1)).toBe(0);
    expect(span(0.65, 0.3, 1)).toBeCloseTo(0.5);
    expect(span(1, 0.3, 1)).toBe(1);
  });
});
