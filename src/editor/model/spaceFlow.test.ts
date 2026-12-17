import { describe, expect, it } from 'vitest';
import { setFlowCue } from './spaceFlow';

describe('setFlowCue', () => {
  it('creates the list when missing', () => {
    expect(setFlowCue(undefined, 'send', 210)).toEqual([{ id: 'send', atFrame: 210 }]);
  });

  it('keeps cues in step order and preserves an authored durationFrames', () => {
    const flow = [
      { id: 'send' as const, atFrame: 206, durationFrames: 30 },
      { id: 'more' as const, atFrame: 26 },
    ];
    expect(setFlowCue(flow, 'invite', 72)).toEqual([
      { id: 'more', atFrame: 26 },
      { id: 'invite', atFrame: 72 },
      { id: 'send', atFrame: 206, durationFrames: 30 },
    ]);
    expect(setFlowCue(flow, 'send', 220)).toEqual([
      { id: 'more', atFrame: 26 },
      { id: 'send', atFrame: 220, durationFrames: 30 },
    ]);
    expect(flow[0]).toEqual({ id: 'send', atFrame: 206, durationFrames: 30 });
  });

  it('clamps to non-negative integer frames', () => {
    expect(setFlowCue([], 'more', -5)).toEqual([{ id: 'more', atFrame: 0 }]);
    expect(setFlowCue([], 'more', 26.6)).toEqual([{ id: 'more', atFrame: 27 }]);
  });
});
