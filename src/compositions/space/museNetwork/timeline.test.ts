import { describe, expect, it } from 'vitest';
import { spaceBuildEndFrame } from '../animation';
import {
  isMuseNetworkState,
  MUSE_NETWORK_STATE_PROGRESS,
  MUSE_NETWORK_STEPS,
  museNetworkEndFrame,
  museNetworkProgress,
} from './timeline';

describe('museNetwork timeline', () => {
  it('reaches full completion at museNetworkEndFrame and stays monotonic across fractional frames', () => {
    const end = museNetworkEndFrame(24);
    expect(end).toBe(28);
    expect(spaceBuildEndFrame('muse-network', 24)).toBe(end);

    expect(museNetworkProgress(-10, 24)).toEqual(MUSE_NETWORK_STATE_PROGRESS.initial);
    expect(museNetworkProgress(0, 24)).toEqual(MUSE_NETWORK_STATE_PROGRESS.initial);
    expect(museNetworkProgress(end, 24)).toEqual(MUSE_NETWORK_STATE_PROGRESS.connected);
    expect(museNetworkProgress(end + 100, 24)).toEqual(MUSE_NETWORK_STATE_PROGRESS.connected);

    let prev = museNetworkProgress(0, 24);
    for (let f = 0.5; f <= end; f += 0.5) {
      const curr = museNetworkProgress(f, 24);
      for (const key of Object.keys(MUSE_NETWORK_STEPS) as (keyof typeof MUSE_NETWORK_STEPS)[]) {
        expect(curr[key]).toBeGreaterThanOrEqual(prev[key]);
        expect(curr[key]).toBeLessThanOrEqual(1);
      }
      prev = curr;
    }
  });

  it('staggers the three paired Muse bubbles before the Activity request row settles', () => {
    const mid = museNetworkProgress(12, 24);
    expect(mid.pair1).toBeGreaterThan(mid.pair2);
    expect(mid.pair2).toBeGreaterThan(mid.pair3);
    expect(mid.pair3).toBeGreaterThan(mid.activity);
    expect(mid.activity).toBe(0);
  });

  it('keeps the same duration in seconds across frame rates', () => {
    const at24 = museNetworkEndFrame(24) / 24;
    const at60 = museNetworkEndFrame(60) / 60;
    expect(Math.abs(at24 - at60)).toBeLessThan(0.05);
  });

  it('validates MuseNetworkState type guard', () => {
    expect(isMuseNetworkState('initial')).toBe(true);
    expect(isMuseNetworkState('connected')).toBe(true);
    expect(isMuseNetworkState('other')).toBe(false);
  });
});
