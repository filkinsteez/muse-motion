import { describe, expect, it } from 'vitest';
import { revenueAreaPath, revenueLinePath } from './revenueSeries';

const FIRST_X = 1.15008;
const LAST_X = 308.15;

function endPoint(d: string): { x: number; y: number } {
  const n = d.match(/-?\d*\.?\d+/g)!.map(Number);
  return { x: n[n.length - 2], y: n[n.length - 1] };
}

describe('revenueSeries', () => {
  it('draws nothing before the reveal and the exact Figma line once it lands', () => {
    expect(revenueLinePath(0)).toBeNull();
    expect(revenueAreaPath(-0.2)).toBeNull();
    const full = revenueLinePath(1)!;
    expect(full.startsWith('M1.15008 48.4423C1.57608 48.4013')).toBe(true);
    expect(full.endsWith('C306.444 58.3413 307.724 56.3783 308.15 55.7583')).toBe(true);
    expect(full.match(/C/g)).toHaveLength(120);
    expect(revenueAreaPath(1)).toBe(`${full}V124.082H${FIRST_X}Z`);
  });

  it('cuts the line exactly at the reveal head and closes the area under it to the $0 baseline', () => {
    const half = revenueLinePath(0.5)!;
    expect(endPoint(half).x).toBeCloseTo(FIRST_X + (LAST_X - FIRST_X) * 0.5, 3);
    expect(revenueAreaPath(0.5)).toBe(`${half}V124.082H${FIRST_X}Z`);
  });

  it('advances the pen continuously: the head moves right and stays on the curve between frames', () => {
    let prev = endPoint(revenueLinePath(1 / 400)!);
    for (let i = 2; i <= 400; i++) {
      const head = endPoint(revenueLinePath(i / 400)!);
      expect(head.x).toBeGreaterThan(prev.x);
      expect(head.x - prev.x).toBeLessThan(1);
      expect(Math.abs(head.y - prev.y)).toBeLessThan(6);
      prev = head;
    }
  });
});
