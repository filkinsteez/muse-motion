import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from '../animation';
import {
  SKI_LIFT_STATE_PROGRESS,
  SKI_LIFT_STEPS,
  phase,
  skiLiftTicketsEndFrame,
  skiLiftTicketsProgress,
  tapDepth,
  type SkiLiftStep,
} from './timeline';

describe('ski lift tickets payoff timeline', () => {
  it('progresses monotonically through tap, confirm, openSpace, scroll, daysHighlight, and liftBadge', () => {
    expect(skiLiftTicketsProgress(0, 24)).toEqual(SKI_LIFT_STATE_PROGRESS.confirm);

    const stepOrder: SkiLiftStep[] = ['tap', 'confirm', 'openSpace', 'scroll', 'daysHighlight', 'liftBadge'];
    const starts = stepOrder.map((k) => SKI_LIFT_STEPS[k].start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);

    // Phase 1 hold after confirm (f36..f43): booked confirmed, space not yet opened.
    expect(skiLiftTicketsProgress(40, 24)).toEqual(SKI_LIFT_STATE_PROGRESS.booked);

    // Mid Phase 2 scroll & lift badge transition
    const mid = skiLiftTicketsProgress(76, 24);
    expect(mid.openSpace).toBe(1);
    expect(mid.scroll).toBeGreaterThan(0.8);
    expect(mid.scroll).toBeLessThan(1);
    expect(mid.daysHighlight).toBeGreaterThan(0.5);
    expect(mid.liftBadge).toBeGreaterThan(0);
    expect(mid.liftBadge).toBeLessThan(1);

    // Settled final state at end frame
    expect(skiLiftTicketsProgress(skiLiftTicketsEndFrame(24), 24)).toEqual(SKI_LIFT_STATE_PROGRESS.space);
  });

  it('lands at exact frame 92 at 24fps and scales cleanly across fps with monotonic fractional progress', () => {
    expect(skiLiftTicketsEndFrame(24)).toBe(92);
    expect(skiLiftTicketsEndFrame(60)).toBe(230);
    expect(spaceBuildEndFrame('ski-lift-tickets', 24)).toBe(92);

    const steps = Object.keys(SKI_LIFT_STEPS) as SkiLiftStep[];
    let prev = skiLiftTicketsProgress(0, 24);
    for (let f = 0.25; f <= 104; f += 0.25) {
      const next = skiLiftTicketsProgress(f, 24);
      for (const k of steps) {
        expect(next[k]).toBeGreaterThanOrEqual(prev[k]);
        expect(next[k]).toBeGreaterThanOrEqual(0);
        expect(next[k]).toBeLessThanOrEqual(1);
      }
      prev = next;
    }
  });

  it('curves tapDepth cleanly 0 -> 1 -> 0 and eases sub-phases', () => {
    expect(tapDepth(0)).toBe(0);
    expect(tapDepth(0.5)).toBeCloseTo(1, 9);
    expect(tapDepth(1)).toBe(0);
    expect(phase(0.2, 0.3, 0.9)).toBe(0);
    expect(phase(0.6, 0.3, 0.9)).toBeCloseTo(0.5);
    expect(phase(0.95, 0.3, 0.9)).toBe(1);
  });
});
