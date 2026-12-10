import { describe, expect, it } from 'vitest';
import { transitionCutLogVelocity } from '../../compositions/transitions/lensWarp';
import {
  computeTransitionPreviewTarget,
  defaultBeatTransition,
  hasActiveBeatTransition,
  isTransitionActive,
  transitionPillDurations,
  transitionPillLabel,
  transitionPreviewBeatFrame,
} from './transitions';

describe('editor transition helpers', () => {
  it('seeds smart C¹ velocity-matched defaults per beat type and transition edge', () => {
    const phoneOut = defaultBeatTransition('phone', 'out', 'lens-warp');
    const sceneIn = defaultBeatTransition('scene', 'in', 'lens-warp');
    const sceneOut = defaultBeatTransition('scene', 'out', 'lens-warp');
    const phoneIn = defaultBeatTransition('phone', 'in', 'lens-warp');
    const cardIn = defaultBeatTransition('card', 'in', 'velocity');

    expect(phoneOut).toEqual({
      kind: 'lens-warp',
      direction: 'in',
      durationFrames: 12,
      zoom: 2.05,
      warp: 0.65,
    });
    expect(sceneIn).toEqual({
      kind: 'lens-warp',
      direction: 'in',
      durationFrames: 8,
      zoom: 1.62,
      warp: 0.65,
    });
    expect(sceneOut).toEqual({
      kind: 'lens-warp',
      direction: 'out',
      durationFrames: 8,
      zoom: 1.55,
      warp: 0.6,
    });
    expect(phoneIn).toEqual({
      kind: 'lens-warp',
      direction: 'out',
      durationFrames: 12,
      zoom: 1.95,
      warp: 0.6,
    });
    expect(cardIn).toEqual({
      kind: 'velocity',
      direction: 'in',
      durationFrames: 8,
      zoom: 1.55,
    });

    // Matched 1:1 C¹ log-velocity across both phone↔scene cut directions (< 3% tolerance).
    const vPhoneOut = transitionCutLogVelocity(phoneOut, 'out');
    const vSceneIn = transitionCutLogVelocity(sceneIn, 'in');
    expect(vPhoneOut).toBeGreaterThan(0);
    expect(vSceneIn).toBeGreaterThan(0);
    expect(Math.abs(vPhoneOut / vSceneIn - 1)).toBeLessThan(0.03);

    const vSceneOut = transitionCutLogVelocity(sceneOut, 'out');
    const vPhoneIn = transitionCutLogVelocity(phoneIn, 'in');
    expect(vSceneOut).toBeLessThan(0);
    expect(vPhoneIn).toBeLessThan(0);
    expect(Math.abs(vSceneOut / vPhoneIn - 1)).toBeLessThan(0.03);
  });

  it('identifies active transitions and computes non-overlapping pill durations', () => {
    expect(isTransitionActive(undefined)).toBe(false);
    expect(isTransitionActive({ kind: 'none', direction: 'in', durationFrames: 10 })).toBe(false);
    expect(isTransitionActive({ kind: 'lens-warp', direction: 'in', durationFrames: 0 })).toBe(false);
    expect(isTransitionActive({ kind: 'lens-warp', direction: 'in', durationFrames: 10 })).toBe(true);

    expect(
      hasActiveBeatTransition({
        inTransition: { kind: 'none', direction: 'in', durationFrames: 12 },
        outTransition: { kind: 'velocity', direction: 'in', durationFrames: 10 },
      }),
    ).toBe(true);

    expect(
      transitionPillDurations({
        durationFrames: 132,
        inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 12 },
        outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10 },
      }),
    ).toEqual({ inFrames: 12, outFrames: 10 });

    expect(
      transitionPillDurations({
        durationFrames: 10,
        inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8 },
        outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8 },
      }),
    ).toEqual({ inFrames: 5, outFrames: 5 });
  });

  it('computes WYSIWYG auto-seek targets (+2 for in, -3 for out) only when playhead is outside active window', () => {
    // In transition [0, 12) on a 192-frame beat.
    expect(transitionPreviewBeatFrame(192, 'in', 12)).toBe(2);
    expect(computeTransitionPreviewTarget(0, 192, 'in', 12)).toBeNull();
    expect(computeTransitionPreviewTarget(2, 192, 'in', 12)).toBeNull();
    expect(computeTransitionPreviewTarget(11, 192, 'in', 12)).toBeNull();
    expect(computeTransitionPreviewTarget(12, 192, 'in', 12)).toBe(2);
    expect(computeTransitionPreviewTarget(90, 192, 'in', 12)).toBe(2);
    expect(computeTransitionPreviewTarget(-10, 192, 'in', 12)).toBe(2);

    // Out transition (122, 132) on a 132-frame beat (durationFrames = 10 -> outStart = 122).
    expect(transitionPreviewBeatFrame(132, 'out', 10)).toBe(129);
    expect(computeTransitionPreviewTarget(122, 132, 'out', 10)).toBe(129); // outStart is inactive u=0
    expect(computeTransitionPreviewTarget(123, 132, 'out', 10)).toBeNull();
    expect(computeTransitionPreviewTarget(129, 132, 'out', 10)).toBeNull();
    expect(computeTransitionPreviewTarget(131, 132, 'out', 10)).toBeNull();
    expect(computeTransitionPreviewTarget(40, 132, 'out', 10)).toBe(129);
    expect(computeTransitionPreviewTarget(140, 132, 'out', 10)).toBe(129);

    // Ultra-short transition stays strictly inside active integer bounds.
    expect(transitionPreviewBeatFrame(10, 'in', 2)).toBe(1);
    expect(transitionPreviewBeatFrame(10, 'out', 2)).toBe(9);
  });

  it('steps pill labels cleanly by width with zero truncation', () => {
    expect(transitionPillLabel('lens-warp', 'in', 60)).toBe('Warp in');
    expect(transitionPillLabel('lens-warp', 'out', 60)).toBe('Warp out');
    expect(transitionPillLabel('velocity', 'in', 60)).toBe('Vel in');
    expect(transitionPillLabel('velocity', 'out', 60)).toBe('Vel out');
    expect(transitionPillLabel('lens-warp', 'out', 30)).toBe('Warp');
    expect(transitionPillLabel('velocity', 'in', 30)).toBe('Vel');
    expect(transitionPillLabel('lens-warp', 'in', 18)).toBe('W');
    expect(transitionPillLabel('velocity', 'out', 18)).toBe('V');
    expect(transitionPillLabel('lens-warp', 'in', 10)).toBeNull();
  });
});
