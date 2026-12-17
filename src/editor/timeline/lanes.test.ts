import { describe, expect, it } from 'vitest';
import { assignLanes, type LaneItem } from './lanes';

const item = (id: string, left: number, right: number): LaneItem => ({ id, left, right });
const lanesOf = (layout: ReturnType<typeof assignLanes>) => Object.fromEntries([...layout.slots].map(([id, s]) => [id, s.lane]));

describe('assignLanes', () => {
  it('keeps non-overlapping items on one lane and reports zero lanes when empty', () => {
    expect(assignLanes([]).laneCount).toBe(0);
    const layout = assignLanes([item('a', 0, 10), item('b', 10, 20), item('c', 30, 40)]);
    expect(layout.laneCount).toBe(1);
    expect(lanesOf(layout)).toEqual({ a: 0, b: 0, c: 0 });
  });

  it('pushes overlapping items to the next free lane and reuses lanes once they are free', () => {
    const layout = assignLanes([item('pull-back', 396, 447), item('fade', 437, 447), item('out', 438, 448), item('later', 450, 460)]);
    expect(lanesOf(layout)).toEqual({ 'pull-back': 0, fade: 1, out: 2, later: 0 });
    expect(layout.laneCount).toBe(3);
  });

  it('is independent of input order on a fresh layout', () => {
    const items = [item('a', 0, 44), item('b', 0, 8), item('c', 20, 30), item('d', 64, 104)];
    expect(lanesOf(assignLanes(items))).toEqual(lanesOf(assignLanes([...items].reverse())));
  });

  it('moves only the item being dragged: unchanged items keep their lanes', () => {
    const first = assignLanes([item('a', 0, 40), item('b', 60, 100)]);
    expect(lanesOf(first)).toEqual({ a: 0, b: 0 });

    // Drag a (the earlier item) onto b: a changes lane, b stays put.
    const overlapped = assignLanes([item('a', 50, 90), item('b', 60, 100)], first.slots);
    expect(lanesOf(overlapped)).toEqual({ a: 1, b: 0 });

    // Keep dragging a while it still overlaps b: no lane flip-flop.
    const still = assignLanes([item('a', 55, 95), item('b', 60, 100)], overlapped.slots);
    expect(lanesOf(still)).toEqual({ a: 1, b: 0 });

    // Drag a clear of b: it drops back and the empty lane collapses.
    const clear = assignLanes([item('a', 110, 150), item('b', 60, 100)], still.slots);
    expect(lanesOf(clear)).toEqual({ a: 0, b: 0 });
    expect(clear.laneCount).toBe(1);
  });

  it('re-packs from scratch when every extent changes (first measure / zoom) and collapses emptied lanes', () => {
    // Before the view is measured everything is squeezed together and stacks.
    const squeezed = assignLanes([item('a', 0, 2), item('b', 1, 3), item('c', 6, 8)]);
    expect(squeezed.laneCount).toBe(2);
    const measured = assignLanes([item('a', 0, 40), item('b', 60, 100), item('c', 120, 160)], squeezed.slots);
    expect(lanesOf(measured)).toEqual({ a: 0, b: 0, c: 0 });
    expect(measured.laneCount).toBe(1);

    // An item deleted from the middle lane: the lane above keeps its order but drops down.
    const stacked = assignLanes([item('a', 0, 40), item('b', 20, 60), item('c', 30, 70)]);
    expect(lanesOf(stacked)).toEqual({ a: 0, b: 1, c: 2 });
    const removed = assignLanes([item('a', 0, 40), item('c', 30, 70)], stacked.slots);
    expect(lanesOf(removed)).toEqual({ a: 0, c: 1 });
    expect(removed.laneCount).toBe(2);
  });
});
