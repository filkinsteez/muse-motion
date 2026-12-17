import { describe, expect, it } from 'vitest';
import type { PhoneBeat, ScreenState } from '../../engine/schema';
import { activeScreenIndex, screenClock, threadFrame, videoSourceFrame } from './screenState';

const states: ScreenState[] = [
  { kind: 'placeholder', atFrame: 0, title: 'first' },
  { kind: 'image', atFrame: 48, asset: 'still' },
  { kind: 'video', atFrame: 48, asset: 'capture', trimInFrame: 12 },
];

describe('activeScreenIndex', () => {
  it('picks the latest state that has started (hard cuts)', () => {
    expect(activeScreenIndex(states, 0)).toBe(0);
    expect(activeScreenIndex(states, 47)).toBe(0);
    expect(activeScreenIndex(states, 48)).toBe(2);
    expect(activeScreenIndex(states, 500)).toBe(2);
  });

  it('returns -1 before the first state and for an empty list', () => {
    expect(activeScreenIndex([], 10)).toBe(-1);
    expect(activeScreenIndex([{ kind: 'image', atFrame: 10, asset: 'x' }], 5)).toBe(-1);
  });

  it('orders by atFrame, not list position', () => {
    const unsorted: ScreenState[] = [
      { kind: 'image', atFrame: 48, asset: 'later' },
      { kind: 'image', atFrame: 0, asset: 'earlier' },
    ];
    expect(activeScreenIndex(unsorted, 10)).toBe(1);
    expect(activeScreenIndex(unsorted, 60)).toBe(0);
  });
});

describe('screen clocks', () => {
  const beat = { screenStartFrame: 24 } as PhoneBeat;

  it('measures from screenStartFrame', () => {
    expect(screenClock(beat, 0)).toBe(-24);
    expect(screenClock(beat, 30)).toBe(6);
  });

  it('holds the first video frame until the clock starts, offset by the trim and scaled by playbackRate', () => {
    const video = states[2] as Extract<ScreenState, { kind: 'video' }>;
    expect(videoSourceFrame(video, -10)).toBe(12);
    expect(videoSourceFrame(video, 0)).toBe(12);
    expect(videoSourceFrame(video, 5)).toBe(17);
    expect(videoSourceFrame({ kind: 'video', atFrame: 0, asset: 'x' }, 5)).toBe(5);
    expect(videoSourceFrame({ kind: 'video', atFrame: 0, asset: 'x', trimInFrame: 100, playbackRate: 1.5 }, 10)).toBe(115);
    expect(videoSourceFrame({ kind: 'video', atFrame: 0, asset: 'x', trimInFrame: 100, playbackRate: 1.5 }, -4)).toBe(100);
  });

  it('offsets the thread clock by conversationStart', () => {
    const thread: Extract<ScreenState, { kind: 'thread' }> = {
      kind: 'thread',
      atFrame: 0,
      conversation: 'request',
      template: 'conversationHistory',
      conversationStart: 6,
    };
    expect(threadFrame(thread, 30)).toBe(24);
    expect(threadFrame({ ...thread, conversationStart: undefined }, -3)).toBe(-3);
  });
});
