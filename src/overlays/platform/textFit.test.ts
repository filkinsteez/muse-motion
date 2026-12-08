import { describe, expect, it } from 'vitest';
import { estimateTextWidth, fitText } from './textFit';

describe('estimateTextWidth', () => {
  it('grows with length, size, and weight', () => {
    expect(estimateTextWidth('', 40)).toBe(0);
    expect(estimateTextWidth('muse muse', 40)).toBeGreaterThan(estimateTextWidth('muse', 40));
    expect(estimateTextWidth('muse', 40)).toBeCloseTo(estimateTextWidth('muse', 20) * 2);
    expect(estimateTextWidth('muse', 40, 700)).toBeGreaterThan(estimateTextWidth('muse', 40, 400));
    expect(estimateTextWidth('mw', 40)).toBeGreaterThan(estimateTextWidth('il', 40));
  });
});

describe('fitText', () => {
  it('keeps text that fits, suffix included', () => {
    expect(fitText('Get more done together with Muse.', 760, 37)).toEqual({ text: 'Get more done together with Muse.', truncated: false });
  });

  it('drops whole words so text plus suffix fits', () => {
    const fitted = fitText('Your Muses coordinate the back-and-forth', 760, 37, { suffix: '… more', suffixWeight: 600 });
    expect(fitted.truncated).toBe(true);
    expect('Your Muses coordinate the back-and-forth'.startsWith(fitted.text)).toBe(true);
    expect(fitted.text.endsWith(' ')).toBe(false);
    expect(estimateTextWidth(fitted.text, 37) + estimateTextWidth('… more', 37, 600)).toBeLessThanOrEqual(760);
  });

  it('cuts a single long word by characters', () => {
    const fitted = fitText('Supercalifragilistic', 120, 40);
    expect(fitted.truncated).toBe(true);
    expect(estimateTextWidth(fitted.text, 40)).toBeLessThanOrEqual(120);
    expect(fitted.text.length).toBeGreaterThan(0);
  });
});
