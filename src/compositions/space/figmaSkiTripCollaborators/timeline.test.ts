import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from '../animation';
import { COLLABORATOR_STEP_IDS } from './steps';
import {
  COLLABORATOR_STEP_DEFAULTS,
  GENTLE_SPRING,
  PRESS_FRAMES,
  SHEET_SPRING,
  collaboratorFlowFinished,
  collaboratorFlowProgress,
  figmaSkiTripCollaboratorsEndFrame,
  pressAmount,
  resolveCollaboratorSteps,
  sheetSpring,
  type CollaboratorFlowProgress,
  type SpringShape,
} from './timeline';

const KEYS = Object.keys(collaboratorFlowFinished()) as (keyof CollaboratorFlowProgress)[];

describe('figma-ski-trip-collaborators timeline', () => {
  it('fills omitted steps from the defaults and lets flow cues retime any step', () => {
    const defaults = resolveCollaboratorSteps(undefined, 24);
    for (const id of COLLABORATOR_STEP_IDS) expect(defaults[id].at).toBe(COLLABORATOR_STEP_DEFAULTS[id].atFrame);
    expect(defaults.more.start).toBe(defaults.more.at + PRESS_FRAMES);
    expect(defaults.done.start).toBe(defaults.done.at);

    const retimed = resolveCollaboratorSteps([{ id: 'send', atFrame: 240, durationFrames: 30 }], 24);
    expect(retimed.send).toEqual({ id: 'send', at: 240, start: 240 + PRESS_FRAMES, duration: 30 });
    expect(retimed.select.at).toBe(COLLABORATOR_STEP_DEFAULTS.select.atFrame);

    expect(resolveCollaboratorSteps(undefined, 48).invite.at).toBe(COLLABORATOR_STEP_DEFAULTS.invite.atFrame * 2);
  });

  it('reports the space build end from the last settled step, honouring flow cues', () => {
    const done = COLLABORATOR_STEP_DEFAULTS.done;
    expect(figmaSkiTripCollaboratorsEndFrame(24)).toBe(done.atFrame + done.durationFrames);
    expect(spaceBuildEndFrame('figma-ski-trip-collaborators', 24, { flow: [{ id: 'done', atFrame: 400, durationFrames: 20 }] })).toBe(420);
  });

  it('springs like a critically damped sheet: from rest, monotonic, no overshoot, settled exactly at 1', () => {
    const N = 400;
    const peaks = new Map<SpringShape, { step: number; at: number }>();
    for (const shape of [SHEET_SPRING, GENTLE_SPRING]) {
      expect(sheetSpring(0, shape)).toBe(0);
      expect(sheetSpring(1, shape)).toBe(1);
      let prev = 0;
      let prevStep = 0;
      let maxStepChange = 0;
      const peak = { step: 0, at: 0 };
      for (let i = 1; i <= N; i++) {
        const v = sheetSpring(i / N, shape);
        expect(v).toBeGreaterThanOrEqual(prev);
        expect(v).toBeLessThanOrEqual(1);
        const step = v - prev;
        if (i > 1) maxStepChange = Math.max(maxStepChange, Math.abs(step - prevStep));
        if (step > peak.step) Object.assign(peak, { step, at: i / N });
        prev = v;
        prevStep = step;
      }
      peaks.set(shape, peak);
      // Eases in: the first 1/16 of the move covers well under 1% of the travel.
      expect(sheetSpring(1 / 16, shape)).toBeLessThan(0.01);
      // Velocity is continuous (C¹): neighbouring steps differ by a sliver of the peak step.
      expect(maxStepChange).toBeLessThan(0.0006);
      // And it is essentially at rest before the end, so the last frames never lurch.
      expect(1 - sheetSpring(0.95, shape)).toBeLessThan(0.01);
    }
    expect(1 - sheetSpring(0.85)).toBeLessThan(0.01);
    // The gentle shape builds speed for longer and peaks lower, so a big move under a held camera never lurches.
    const sheet = peaks.get(SHEET_SPRING)!;
    const gentle = peaks.get(GENTLE_SPRING)!;
    expect(gentle.step * N).toBeLessThan(2.6);
    expect(gentle.step).toBeLessThan(0.8 * sheet.step);
    expect(gentle.at).toBeGreaterThan(1.5 * sheet.at);
  });

  it('expands from the pressed ellipsis immediately and resolves the labels as it slows', () => {
    const steps = resolveCollaboratorSteps([{ id: 'permissions', atFrame: 250, durationFrames: 14 }], 24);
    const { start, duration } = steps.permissions;
    const at = (f: number) => collaboratorFlowProgress(start + f, steps, 24);
    expect(at(0).menu).toBe(0);
    expect(at(1).menu).toBeGreaterThan(0.1);
    expect(at(1).menuFade).toBe(0);
    expect(at(duration / 2).menuFade).toBeGreaterThan(0.85);
    expect(at(duration).menuFade).toBe(1);
    expect(at(duration).menu).toBe(1);
    for (let f = 1; f < duration; f++) {
      const speed = at(f + 1).menu - at(f).menu;
      expect(speed).toBeGreaterThan(0);
      expect(speed).toBeLessThan(at(f).menu - at(f - 1).menu);
    }
  });

  it('presses in, holds, and releases smoothly', () => {
    expect(pressAmount(9.99, 10, 24)).toBe(0);
    expect(pressAmount(14, 10, 24)).toBeCloseTo(1, 6);
    expect(pressAmount(10 + PRESS_FRAMES + 8, 10, 24)).toBeCloseTo(0, 6);
    expect(pressAmount(40, 10, 24, true)).toBe(1);
  });

  it('starts on the Space home, finishes on Figma 59:25760, and never pops between sub-frames', () => {
    const steps = resolveCollaboratorSteps(undefined, 24);
    const start = collaboratorFlowProgress(-1, steps, 24);
    for (const key of KEYS) expect(start[key]).toBe(0);

    const finished = collaboratorFlowFinished();
    const end = collaboratorFlowProgress(figmaSkiTripCollaboratorsEndFrame(24) + 10, steps, 24);
    for (const key of KEYS) {
      if (key.startsWith('press')) continue;
      expect(end[key]).toBeCloseTo(finished[key], 9);
    }

    // Quarter-frame sampling (motion-blur sub-frames): no value may jump by more than a fraction per quarter frame.
    let prev = collaboratorFlowProgress(0, steps, 24);
    let maxJump = 0;
    for (let f = 0.25; f <= figmaSkiTripCollaboratorsEndFrame(24) + 4; f += 0.25) {
      const next = collaboratorFlowProgress(f, steps, 24);
      for (const key of KEYS) maxJump = Math.max(maxJump, Math.abs(next[key] - prev[key]));
      prev = next;
    }
    expect(maxJump).toBeLessThan(0.12);
  });
});
