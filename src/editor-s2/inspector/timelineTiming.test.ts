import { describe, expect, it } from 'vitest';
import type { PhoneMove } from '../../engine/schema';
import { entranceOffTimeline, entranceOnTimeline, poseLengthOffTimeline, withEntranceDirection } from './timelineTiming';

const move = (patch: Partial<PhoneMove>): PhoneMove => ({ direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint', ...patch });

describe('which timing the timeline can edit', () => {
  it('an entrance has an In pill when it moves and has length inside the clip', () => {
    expect(entranceOnTimeline(move({}), 120)).toBe(true);
    expect(entranceOnTimeline(move({ startFrame: 110 }), 120)).toBe(true);
    expect(entranceOnTimeline(move({ direction: 'none' }), 120)).toBe(false);
    expect(entranceOnTimeline(move({ durationFrames: 0 }), 120)).toBe(false);
    expect(entranceOnTimeline(move({ startFrame: 120 }), 120)).toBe(false);
  });

  it('only a moving entrance without a pill needs inspector timing; "None" needs none', () => {
    expect(entranceOffTimeline(move({ durationFrames: 0 }), 120)).toBe(true);
    expect(entranceOffTimeline(move({ startFrame: 200 }), 120)).toBe(true);
    expect(entranceOffTimeline(move({}), 120)).toBe(false);
    expect(entranceOffTimeline(move({ direction: 'none', durationFrames: 0 }), 120)).toBe(false);
  });

  it('a cut pose has no length to trim; a pose with length does', () => {
    const pose = { id: 'p', startFrame: 10, easing: 'linear' as const };
    expect(poseLengthOffTimeline({ ...pose, durationFrames: 0 })).toBe(true);
    expect(poseLengthOffTimeline({ ...pose, durationFrames: 1 })).toBe(false);
  });
});

describe('withEntranceDirection', () => {
  it('keeps the timing of an entrance that already has a pill', () => {
    expect(withEntranceDirection(move({ startFrame: 6, durationFrames: 14 }), 'left', 120, 24)).toEqual(move({ direction: 'left', startFrame: 6, durationFrames: 14 }));
    expect(withEntranceDirection(move({}), 'none', 120, 24)).toEqual(move({ direction: 'none' }));
  });

  it('gives an entrance with no length the default one from the clip start, so its pill appears', () => {
    const split = move({ direction: 'none', startFrame: 0, durationFrames: 0 });
    expect(withEntranceDirection(split, 'bottom', 120, 24)).toEqual(move({ direction: 'bottom', startFrame: 0, durationFrames: 20 }));
    expect(withEntranceDirection(split, 'top', 12, 24)).toEqual(move({ direction: 'top', startFrame: 0, durationFrames: 12 }));
    expect(withEntranceDirection(move({ startFrame: 300 }), 'right', 120, 30)).toEqual(move({ direction: 'right', startFrame: 0, durationFrames: 25 }));
  });
});
