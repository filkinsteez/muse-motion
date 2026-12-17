import { describe, expect, it } from 'vitest';
import { TYPING_LEAD_FRAMES } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import type { Anchor, FormatId, Participant, Point, Rect } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { bubbleMetrics } from '../bubbles/metrics';
import { formatSafeRect, layoutBubbles, lineVisibleFrom, type BubbleSize } from './bubbleLayout';

const F16 = FORMATS['16x9'];
const F9 = FORMATS['9x16'];
const GAP16 = bubbleMetrics('16x9').stackGap;
const TURN16 = bubbleMetrics('16x9').turnGap;
const GAP9 = bubbleMetrics('9x16').stackGap;
const TURN9 = bubbleMetrics('9x16').turnGap;

function participant(id: string, anchors: Partial<Record<FormatId, Anchor>> = {}): Participant {
  return {
    id,
    kind: 'agent',
    displayName: id,
    ownerLabel: `${id} label`,
    color: { bubbleFill: '#ECECEE', bubbleText: '#2A2A2A', label: '#555555' },
    sceneAnchors: anchors,
  };
}

const A = participant('a', {
  '16x9': { x: 200, y: 100, align: 'left', maxWidth: 600 },
  '9x16': { x: 65, y: 260, align: 'left', maxWidth: 700 },
});
const B = participant('b', {
  '16x9': { x: 1700, y: 100, align: 'right', maxWidth: 600 },
  '9x16': { x: 910, y: 260, align: 'right', maxWidth: 700 },
});

let nextIndex = 0;
function line(
  id: string,
  speaker: Participant,
  inFrame: number,
  outFrame = 168,
  extra: { typing?: boolean; positions?: Partial<Record<FormatId, Point>>; index?: number } = {},
): ResolvedLine {
  return {
    id,
    index: extra.index ?? nextIndex++,
    speaker,
    text: id,
    inFrame,
    outFrame,
    typing: extra.typing ?? false,
    positions: extra.positions,
  };
}

const size = (lineId: string, width: number, height: number): BubbleSize => ({ lineId, width, height });

function inside(outer: Rect, r: Rect): boolean {
  return r.x >= outer.x && r.y >= outer.y && r.x + r.width <= outer.x + outer.width + 0.5 && r.y + r.height <= outer.y + outer.height + 0.5;
}

describe('layoutBubbles', () => {
  it('places a bubble at its speaker anchor (left, right, center alignment)', () => {
    const C = participant('c', { '16x9': { x: 960, y: 500, align: 'center', maxWidth: 600 } });
    const rA = layoutBubbles({ lines: [line('l1', A, 5)], sizes: [size('l1', 400, 120)], format: F16, participants: [A, B, C] });
    const rB = layoutBubbles({ lines: [line('l2', B, 55)], sizes: [size('l2', 300, 90)], format: F16, participants: [A, B, C] });
    const rC = layoutBubbles({ lines: [line('l3', C, 90)], sizes: [size('l3', 200, 90)], format: F16, participants: [A, B, C] });
    expect(rA.l1).toEqual({ x: 200, y: 100, width: 400, height: 120 });
    expect(rB.l2).toEqual({ x: 1400, y: 100, width: 300, height: 90 });
    expect(rC.l3).toEqual({ x: 860, y: 500, width: 200, height: 90 });
  });

  it('uses manual positions as-is, even outside the safe area', () => {
    const lines = [line('l1', A, 5, 168, { positions: { '16x9': { x: 10, y: 20 } } })];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 400, 120)], format: F16, participants: [A, B] });
    expect(rects.l1).toEqual({ x: 10, y: 20, width: 400, height: 120 });
    const rects9 = layoutBubbles({ lines, sizes: [size('l1', 400, 120)], format: F9, participants: [A, B] });
    expect(rects9.l1).toEqual({ x: 65, y: 260, width: 400, height: 120 });
  });

  it('stacks a later line from the same speaker below its on-screen bubble', () => {
    const lines = [line('l1', A, 5), line('l2', A, 60)];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 400, 120), size('l2', 300, 90)], format: F16, participants: [A, B] });
    expect(rects.l2.x).toBe(200);
    expect(rects.l2.y).toBe(100 + 120 + GAP16);
  });

  it('returns to the anchor when the earlier bubble has already left', () => {
    const lines = [line('l1', A, 5, 50), line('l2', A, 60)];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 400, 120), size('l2', 300, 90)], format: F16, participants: [A, B] });
    expect(rects.l2).toEqual({ x: 200, y: 100, width: 300, height: 90 });
  });

  it('counts the typing lead as on-screen time', () => {
    const lead = TYPING_LEAD_FRAMES;
    const typed = line('l2', A, 60 + lead - 2, 168, { typing: true });
    expect(lineVisibleFrom(typed)).toBe(58);
    const lines = [line('l1', A, 5, 60), typed];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 400, 120), size('l2', 300, 90)], format: F16, participants: [A, B] });
    expect(rects.l2.y).toBe(100 + 120 + GAP16);
  });

  it('places a turn-switch bubble below the previous speaker by turnGap in portrait', () => {
    const lines = [line('l1', A, 5), line('l2', B, 55)];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 600, 160), size('l2', 600, 100)], format: F9, participants: [A, B] });
    expect(rects.l1).toEqual({ x: 65, y: 260, width: 600, height: 160 });
    expect(rects.l2.x).toBe(310);
    expect(rects.l2.y).toBe(260 + 160 + TURN9);
  });

  it('builds a zigzag chat stack in portrait with equidistant turnGap and tight same-speaker stackGap', () => {
    const lines = [line('l1', A, 5), line('l2', B, 55), line('l3', B, 80), line('l4', A, 103)];
    const sizes = [size('l1', 560, 200), size('l2', 520, 140), size('l3', 480, 100), size('l4', 600, 140)];
    const rects = layoutBubbles({ lines, sizes, format: F9, participants: [A, B] });
    expect(rects.l2.y - (rects.l1.y + rects.l1.height)).toBe(TURN9);
    expect(rects.l3.y - (rects.l2.y + rects.l2.height)).toBe(GAP9);
    expect(rects.l4.y - (rects.l3.y + rects.l3.height)).toBe(TURN9);
    const all = [rects.l1, rects.l2, rects.l3, rects.l4];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap).toBe(false);
      }
    }
  });

  it('enforces exact equidistant chronological turn-spacing across opposite columns in 16x9 (A -> B -> B -> A)', () => {
    const museA = participant('muse-a', { '16x9': { x: 96, y: 72, align: 'left', maxWidth: 460 } });
    const museB = participant('muse-b', { '16x9': { x: 1446, y: 140, align: 'left', maxWidth: 378 } });
    const lines = [
      line('b1', museA, 5, 176),
      line('b2', museB, 51, 176),
      line('b3', museB, 76, 176),
      line('b4', museA, 105, 176),
    ];
    const rects = layoutBubbles({
      lines,
      sizes: [size('b1', 410, 158), size('b2', 370, 200), size('b3', 350, 120), size('b4', 420, 158)],
      format: F16,
      participants: [museA, museB],
    });
    const gap12 = rects.b2.y - (rects.b1.y + rects.b1.height);
    const gap23 = rects.b3.y - (rects.b2.y + rects.b2.height);
    const gap34 = rects.b4.y - (rects.b3.y + rects.b3.height);
    expect(gap12).toBe(TURN16);
    expect(gap23).toBe(GAP16);
    expect(gap34).toBe(TURN16);
    expect(gap12).toBe(gap34);
    expect(rects.b1.x).toBe(96);
    expect(rects.b2.x).toBe(1446);
    expect(rects.b3.x).toBe(1446);
    expect(rects.b4.x).toBe(96);
  });

  it('enforces exact equidistant chronological turn-spacing for 3-turn scenes (A -> B -> A) even with offset speaker anchors', () => {
    const museA = participant('muse-a', { '16x9': { x: 490, y: 95, align: 'right', maxWidth: 394 } });
    const museB = participant('muse-b', { '16x9': { x: 1400, y: 260, align: 'left', maxWidth: 424 } });
    const lines = [line('s1', museA, 6, 180), line('s2', museB, 40, 180), line('s3', museA, 78, 180)];
    const rects = layoutBubbles({
      lines,
      sizes: [size('s1', 360, 117), size('s2', 380, 158), size('s3', 320, 117)],
      format: F16,
      participants: [museA, museB],
    });
    const gap12 = rects.s2.y - (rects.s1.y + rects.s1.height);
    const gap23 = rects.s3.y - (rects.s2.y + rects.s2.height);
    expect(gap12).toBe(TURN16);
    expect(gap23).toBe(TURN16);
    expect(gap12).toBe(gap23);
  });

  it('clamps auto-placed bubbles inside the safe rect', () => {
    const edge = participant('e', { '16x9': { x: 1800, y: 1000, align: 'left', maxWidth: 600 } });
    const lines = [line('l1', edge, 5)];
    const rects = layoutBubbles({ lines, sizes: [size('l1', 400, 120)], format: F16, participants: [edge] });
    const safe = formatSafeRect(F16);
    expect(rects.l1.x).toBe(safe.x + safe.width - 400);
    expect(rects.l1.y).toBe(safe.y + safe.height - 120);
    expect(inside(safe, rects.l1)).toBe(true);
  });

  it('is deterministic regardless of input order (inFrame, then index)', () => {
    const l1 = line('l1', A, 5, 168, { index: 0 });
    const l2 = line('l2', A, 5, 168, { index: 1 });
    const l3 = line('l3', B, 40, 168, { index: 2 });
    const sizes = [size('l1', 400, 120), size('l2', 300, 90), size('l3', 600, 100)];
    const forward = layoutBubbles({ lines: [l1, l2, l3], sizes, format: F9, participants: [A, B] });
    const reversed = layoutBubbles({ lines: [l3, l2, l1], sizes: [...sizes].reverse(), format: F9, participants: [A, B] });
    expect(reversed).toEqual(forward);
    expect(forward.l1.y).toBeLessThan(forward.l2.y);
  });

  it('skips lines without a measured size', () => {
    const rects = layoutBubbles({ lines: [line('l1', A, 5), line('l2', B, 55)], sizes: [size('l2', 300, 90)], format: F16, participants: [A, B] });
    expect(rects.l1).toBeUndefined();
    expect(rects.l2).toBeDefined();
  });

  it('falls back to a default anchor inside the safe area when none is set', () => {
    const plain = participant('plain');
    const other = participant('other');
    for (const format of [F9, F16, FORMATS['4x5']]) {
      const rects = layoutBubbles({
        lines: [line('l1', plain, 5), line('l2', other, 30)],
        sizes: [size('l1', 300, 100), size('l2', 300, 100)],
        format,
        participants: [plain, other],
      });
      expect(inside(formatSafeRect(format), rects.l1)).toBe(true);
      expect(inside(formatSafeRect(format), rects.l2)).toBe(true);
    }
  });

  it('anchors speakers missing from the participant list without throwing', () => {
    const stranger = participant('x', { '16x9': { x: 500, y: 300, align: 'left', maxWidth: 400 } });
    const rects = layoutBubbles({ lines: [line('l1', stranger, 5)], sizes: [size('l1', 300, 90)], format: F16, participants: [A, B] });
    expect(rects.l1).toEqual({ x: 500, y: 300, width: 300, height: 90 });
  });
});
