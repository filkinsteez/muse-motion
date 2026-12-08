import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from '../animation';
import { INVOICES_STATE_PROGRESS, INVOICES_STEPS, invoicesEndFrame, invoicesProgress, pressDepth } from './timeline';

describe('invoices payoff timeline', () => {
  it('holds the Before state, presses Approve, swaps the card, then flips the chips in order', () => {
    expect(invoicesProgress(0, 24)).toEqual(INVOICES_STATE_PROGRESS.before);
    const order = (['press', 'card', 'chip1', 'chip2', 'chip4'] as const).map((k) => INVOICES_STEPS[k].start);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(invoicesProgress(invoicesEndFrame(24), 24)).toEqual(INVOICES_STATE_PROGRESS.after);
    const mid = invoicesProgress(Math.round(1.3 * 24), 24);
    expect(mid.card).toBe(1);
    expect(mid.chip1).toBeGreaterThan(0);
    expect(mid.chip4).toBe(0);
  });

  it('lands by ~2.2 s at any fps and is continuous in fractional frames', () => {
    expect(invoicesEndFrame(24)).toBe(52);
    expect(invoicesEndFrame(60)).toBe(130);
    expect(spaceBuildEndFrame('invoices', 24)).toBe(52);
    let last = 0;
    for (let f = 0; f <= 50; f += 0.25) {
      const card = invoicesProgress(f, 24).card;
      expect(card).toBeGreaterThanOrEqual(last);
      last = card;
    }
  });

  it('pushes the Approve pill in and back out', () => {
    expect(pressDepth(0)).toBe(0);
    expect(pressDepth(0.5)).toBe(1);
    expect(pressDepth(1)).toBe(0);
  });
});
