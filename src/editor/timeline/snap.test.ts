import { describe, expect, it } from 'vitest';
import type { PhoneMove } from '../../engine/schema';
import { createDragSnap, findSnap, ownerPillSnapTargets, pillDragEdges, snapTargetsExcluding, type Snap, type SnapTarget } from './snap';

const target = (frame: number, item: string, owner?: string): SnapTarget => ({ frame, item, owner, top: 0, bottom: 10 });

/** Three staggered end-card phones (f40–f160, f60–f180, f80–f200), frame 0 and the playhead at f104. */
const targets: SnapTarget[] = [
  target(0, 'origin'),
  target(104, 'playhead'),
  target(40, 'clip:a', 'a'),
  target(160, 'clip:a', 'a'),
  target(60, 'clip:b', 'b'),
  target(180, 'clip:b', 'b'),
  target(80, 'clip:c', 'c'),
  target(200, 'clip:c', 'c'),
  target(60, 'entrance:b', 'b'),
  target(84, 'entrance:b', 'b'),
];

describe('findSnap', () => {
  it('snaps the dragged edge to the nearest in/out point within 8px', () => {
    // 3 px per frame: 8px reaches 2 frames either side
    expect(findSnap([179], targets, 3)).toEqual({ delta: 1, target: targets[5] });
    expect(findSnap([182], targets, 3)).toEqual({ delta: -2, target: targets[5] });
    expect(findSnap([176], targets, 3)).toBeNull();
  });

  it('scales the reach with zoom: zoomed in, one frame can already be too far', () => {
    expect(findSnap([179], targets, 10)).toBeNull();
    expect(findSnap([175], targets, 1)).toEqual({ delta: 5, target: targets[5] });
  });

  it('picks whichever dragged edge lands closest, and the first target on a tie', () => {
    expect(findSnap([157, 103], targets, 3)).toEqual({ delta: 1, target: targets[1] });
    expect(findSnap([59], targets, 3)).toEqual({ delta: 1, target: targets[4] });
  });

  it('never snaps a drag to itself or to the other members it drags along', () => {
    const free = snapTargetsExcluding(targets, { owners: ['a', 'b'] });
    expect(free.map((t) => t.item)).toEqual(['origin', 'playhead', 'clip:c', 'clip:c']);
    expect(findSnap([179], free, 3)).toBeNull();
    // a pill drag skips only that pill: its own clip's edges stay targets
    expect(snapTargetsExcluding(targets, { items: ['entrance:b'] }).map((t) => t.item)).not.toContain('entrance:b');
    expect(snapTargetsExcluding(targets, { items: ['entrance:b'] }).map((t) => t.item)).toContain('clip:b');
  });
});

describe('createDragSnap', () => {
  it('snaps only while Shift is held, and releasing Shift continues from the snapped spot without a jump', () => {
    const shown: (Snap | null)[] = [];
    const drag = createDragSnap(targets, 3, (s) => shown.push(s));
    const outEdge = (d: number) => [160 + d];

    expect(drag.apply(19, false, outEdge)).toBe(19);
    expect(shown).toEqual([]);

    // Shift: f179 snaps onto B's out point at f180
    expect(drag.apply(19, true, outEdge)).toBe(20);
    expect(shown.at(-1)?.target.item).toBe('clip:b');

    // Shift up at the same pointer position: the clip stays at f180 and the snap line goes away
    drag.release();
    expect(shown.at(-1)).toBeNull();
    expect(drag.apply(19, false, outEdge)).toBe(20);
    // ...and moves freely from there
    expect(drag.apply(23, false, outEdge)).toBe(24);

    // Shift again: snaps from where it is now (f184 → f180 is 4 frames, out of reach; f182 → f180 is in reach)
    expect(drag.apply(23, true, outEdge)).toBe(24);
    expect(drag.apply(21, true, outEdge)).toBe(20);
    drag.end();
    expect(shown.at(-1)).toBeNull();
  });
});

describe('pill snapping', () => {
  it('gives the edges a pill drag moves: both for a move, one for an edge, only the start for a point', () => {
    expect(pillDragEdges(40, 0, 24, 'move', 5)).toEqual([45, 69]);
    expect(pillDragEdges(40, 0, 24, 'in', 5)).toEqual([45]);
    expect(pillDragEdges(40, 0, 24, 'out', 5)).toEqual([69]);
    expect(pillDragEdges(40, 30, 0, 'move', -2)).toEqual([68]);
  });

  it('lists every pill in/out point on the timeline clock, clamped to the clip as drawn', () => {
    const entrance: PhoneMove = { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' };
    const owner = {
      id: 'a',
      durationFrames: 120,
      entrance,
      punchIn: { startFrame: 50, durationFrames: 0, scale: 1.3 },
      poses: [
        { id: 'p1', startFrame: 100, durationFrames: 60, easing: entrance.easing },
        { id: 'p2', startFrame: 90, durationFrames: 0, easing: entrance.easing },
      ],
    };
    const pills = ownerPillSnapTargets(owner, 40, () => 70, 14);
    expect(pills.map((p) => [p.item, p.frame])).toEqual([
      ['entrance:a', 40],
      ['entrance:a', 64],
      ['punch-in:a', 90],
      ['pose:a:p1', 140],
      ['pose:a:p1', 160],
      ['pose:a:p2', 130],
    ]);
    expect(pills.every((p) => p.owner === 'a' && p.top === 70 && p.bottom === 84)).toBe(true);
    expect(ownerPillSnapTargets({ ...owner, entrance: { ...entrance, direction: 'none' } }, 40, () => 0, 14).map((p) => p.item)).not.toContain(
      'entrance:a',
    );
  });
});
