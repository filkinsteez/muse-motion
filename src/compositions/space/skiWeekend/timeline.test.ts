import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from '../animation';
import { SKI_STATE_PROGRESS, SKI_STEPS, phase, skiWeekendEndFrame, skiWeekendProgress } from './timeline';

describe('ski weekend payoff timeline', () => {
  it('holds the Before state, books the cabin, fills the days in order, then packs', () => {
    expect(skiWeekendProgress(0, 24)).toEqual(SKI_STATE_PROGRESS.before);
    const order = (['book', 'day1', 'day2', 'day3', 'pack'] as const).map((k) => SKI_STEPS[k].start);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(skiWeekendProgress(skiWeekendEndFrame(24), 24)).toEqual(SKI_STATE_PROGRESS.packing);
    const booked = skiWeekendProgress(Math.round(SKI_STEPS.pack.start * 24) - 1, 24);
    expect(booked).toEqual(SKI_STATE_PROGRESS.booked);
    const mid = skiWeekendProgress(33, 24);
    expect(mid.book).toBe(1);
    expect(mid.day1).toBe(1);
    expect(mid.day3).toBeGreaterThan(0);
    expect(mid.day3).toBeLessThan(1);
    expect(mid.pack).toBe(0);
  });

  it('lands by ~2.25 s at any fps and is continuous in fractional frames', () => {
    expect(skiWeekendEndFrame(24)).toBe(54);
    expect(skiWeekendEndFrame(60)).toBe(135);
    expect(spaceBuildEndFrame('ski-weekend', 24)).toBe(54);
    let last = { book: 0, pack: 0 };
    for (let f = 0; f <= 80; f += 0.25) {
      const p = skiWeekendProgress(f, 24);
      expect(p.book).toBeGreaterThanOrEqual(last.book);
      expect(p.pack).toBeGreaterThanOrEqual(last.pack);
      expect(p.book - last.book).toBeLessThan(0.02);
      last = p;
    }
  });

  it('eases each phase on its own sub-range', () => {
    expect(phase(0.2, 0.3, 0.9)).toBe(0);
    expect(phase(0.6, 0.3, 0.9)).toBeCloseTo(0.5);
    expect(phase(0.95, 0.3, 0.9)).toBe(1);
  });
});
