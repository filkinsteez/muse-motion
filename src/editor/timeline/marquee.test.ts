import { describe, expect, it } from 'vitest';
import {
  boxesTouch,
  boxFromPoints,
  clampBox,
  edgeScrollSpeed,
  marqueeHits,
  marqueeStartKind,
  resolveMarqueeSelection,
  type MarqueeTarget,
} from './marquee';

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
const phone = (id: string, left: number, top: number): MarqueeTarget => ({ kind: 'overlay', id, box: box(left, top, left + 100, top + 34) });
const line = (lineId: string, left: number, top: number, beatId = 'chat-beat', conversationId = 'chat'): MarqueeTarget => ({
  kind: 'line',
  beatId,
  conversationId,
  lineId,
  box: box(left, top, left + 60, top + 18),
});

describe('marquee hit-testing', () => {
  it('normalizes a box dragged in any direction', () => {
    expect(boxFromPoints({ x: 200, y: 90 }, { x: 40, y: 10 })).toEqual(box(40, 10, 200, 90));
  });

  it('counts overlapping and touching boxes, not ones that are merely close', () => {
    const target = box(100, 100, 200, 134);
    expect(boxesTouch(box(150, 120, 300, 300), target)).toBe(true);
    expect(boxesTouch(box(0, 0, 100, 100), target)).toBe(true);
    expect(boxesTouch(box(0, 0, 99, 300), target)).toBe(false);
    // a flat horizontal sweep through a clip still selects it
    expect(boxesTouch(box(0, 117, 400, 117), target)).toBe(true);
  });

  it('returns every target the box touches; touching only a pill hits its phone', () => {
    const targets = [phone('a', 100, 27), { kind: 'overlay' as const, id: 'a', box: box(100, 64, 140, 78) }, phone('b', 300, 91)];
    expect(marqueeHits(box(90, 66, 150, 72), targets).map((t) => t.kind === 'overlay' && t.id)).toEqual(['a']);
    expect(marqueeHits(box(0, 0, 500, 200), targets)).toHaveLength(3);
  });

  it('clamps the box to the content so it never grows the scroll area', () => {
    expect(clampBox(box(-20, -5, 1200, 900), 960, 400)).toEqual(box(0, 0, 960, 400));
    expect(clampBox(box(-20, -5, 1200, 900), 0, 0)).toEqual(box(-20, -5, 1200, 900));
  });

  it('knows which kind of track the drag started on', () => {
    const zones = { overlaysBottom: 214, linesTop: 280 };
    expect(marqueeStartKind(40, zones)).toBe('overlay');
    expect(marqueeStartKind(240, zones)).toBeUndefined();
    expect(marqueeStartKind(300, zones)).toBe('line');
  });
});

describe('resolveMarqueeSelection', () => {
  const a = phone('a', 100, 27);
  const b = phone('b', 120, 91);
  const c = phone('c', 140, 155);

  it('selects every phone it touches, the first in timeline order as primary', () => {
    expect(resolveMarqueeSelection([a, b, c], 'overlay')).toEqual({ kind: 'overlay', ids: ['a', 'b', 'c'], primaryId: 'a' });
    expect(resolveMarqueeSelection([])).toBeNull();
  });

  it('selects the cue lines of the one conversation with the most hits', () => {
    const hits = [line('l1', 0, 300), line('x1', 0, 300, 'other-beat', 'other'), line('l2', 0, 321), line('l3', 0, 342)];
    expect(resolveMarqueeSelection(hits, 'line')).toEqual({ kind: 'line', beatId: 'chat-beat', conversationId: 'chat', lineIds: ['l1', 'l2', 'l3'] });
  });

  it('when phones and cues are both hit, the track the drag started on wins, then the kind with more hits', () => {
    const mixed = [a, line('l1', 0, 300), line('l2', 0, 321)];
    expect(resolveMarqueeSelection(mixed, 'overlay')?.kind).toBe('overlay');
    expect(resolveMarqueeSelection(mixed, 'line')?.kind).toBe('line');
    expect(resolveMarqueeSelection(mixed)?.kind).toBe('line');
    expect(resolveMarqueeSelection([a, line('l1', 0, 300)])?.kind).toBe('overlay');
    // started on the device lanes but only touched cues: cues
    expect(resolveMarqueeSelection([line('l1', 0, 300)], 'overlay')?.kind).toBe('line');
  });

  it('shift-marquee adds to the selection of the same kind and keeps its primary', () => {
    expect(resolveMarqueeSelection([c], 'overlay', { overlayIds: ['a'], primaryOverlayId: 'a' })).toEqual({
      kind: 'overlay',
      ids: ['a', 'c'],
      primaryId: 'a',
    });
    expect(
      resolveMarqueeSelection([line('l3', 0, 342)], 'line', {
        overlayIds: [],
        lines: { beatId: 'chat-beat', conversationId: 'chat', lineIds: ['l1'] },
      }),
    ).toEqual({ kind: 'line', beatId: 'chat-beat', conversationId: 'chat', lineIds: ['l1', 'l3'] });
    // lines of another conversation can't join: the new conversation starts fresh
    expect(
      resolveMarqueeSelection([line('x1', 0, 300, 'other-beat', 'other')], 'line', {
        overlayIds: [],
        lines: { conversationId: 'chat', lineIds: ['l1'] },
      }),
    ).toEqual({ kind: 'line', beatId: 'other-beat', conversationId: 'other', lineIds: ['x1'] });
  });
});

describe('edgeScrollSpeed', () => {
  it('is still in the middle, ramps up near an edge, and is full speed past it', () => {
    expect(edgeScrollSpeed(500, 0, 1000)).toBe(0);
    expect(edgeScrollSpeed(984, 0, 1000)).toBe(9);
    expect(edgeScrollSpeed(1200, 0, 1000)).toBe(18);
    expect(edgeScrollSpeed(16, 0, 1000)).toBe(-9);
    expect(edgeScrollSpeed(-50, 0, 1000)).toBe(-18);
    // a viewport too small to have a quiet middle never auto-scrolls
    expect(edgeScrollSpeed(10, 0, 50)).toBe(0);
  });
});
