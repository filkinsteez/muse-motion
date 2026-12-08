import { describe, expect, it } from 'vitest';
import { ROW_REVEAL_FRAMES, TYPING_LEAD_FRAMES } from '../../engine/defaults';
import {
  buildScrollStops,
  footerOpacity,
  footerStartFrame,
  revealT,
  rowAnimation,
  scrollAt,
  scrollFrames,
  scrollTarget,
  THREAD_SCROLL_GEOMETRY,
  typingDot,
  type ThreadLayout,
} from './animation';
import { TYPING_ROW_HEIGHT } from './tokens';

describe('revealT', () => {
  it('is partly visible on the start frame and settled after the duration', () => {
    expect(revealT(9, 10, 8)).toBe(0);
    expect(revealT(10, 10, 8)).toBeCloseTo(1 / 8);
    expect(revealT(17, 10, 8)).toBe(1);
    expect(revealT(40, 10, 8)).toBe(1);
  });
});

describe('rowAnimation', () => {
  it('hides rows before their inFrame and settles after ROW_REVEAL_FRAMES', () => {
    const line = { inFrame: 30, typing: false };
    expect(rowAnimation(line, 29).visible).toBe(false);
    const first = rowAnimation(line, 30);
    expect(first.visible).toBe(true);
    expect(first.opacity).toBeGreaterThan(0);
    expect(first.opacity).toBeLessThan(1);
    expect(first.shiftY).toBeGreaterThan(0);
    const settled = rowAnimation(line, 30 + ROW_REVEAL_FRAMES - 1);
    expect(settled.opacity).toBe(1);
    expect(settled.shiftY).toBe(0);
    expect(settled.bodyOpacity).toBe(1);
  });

  it('keeps lines visible long after they entered (history, outFrame ignored)', () => {
    expect(rowAnimation({ inFrame: 0, typing: false }, 10_000).opacity).toBe(1);
  });

  it('shows typing dots for TYPING_LEAD_FRAMES, then reveals the body', () => {
    const line = { inFrame: 40, typing: true };
    expect(rowAnimation(line, 40 - TYPING_LEAD_FRAMES - 1).visible).toBe(false);
    const typing = rowAnimation(line, 40 - TYPING_LEAD_FRAMES);
    expect(typing.visible).toBe(true);
    expect(typing.typing).toBe(true);
    expect(typing.bodyOpacity).toBe(0);
    const entering = rowAnimation(line, 40);
    expect(entering.typing).toBe(false);
    expect(entering.bodyOpacity).toBeGreaterThan(0);
    expect(entering.bodyOpacity).toBeLessThan(1);
    expect(rowAnimation(line, 40 + ROW_REVEAL_FRAMES).bodyOpacity).toBe(1);
  });
});

describe('footer timing', () => {
  it('starts after the last line has revealed', () => {
    const lines = [
      { inFrame: 5, typing: false },
      { inFrame: 103, typing: false },
      { inFrame: 55, typing: false },
    ];
    const start = footerStartFrame(lines);
    expect(start).toBe(103 + ROW_REVEAL_FRAMES);
    expect(footerOpacity(start - 1, start)).toBe(0);
    expect(footerOpacity(start + ROW_REVEAL_FRAMES, start)).toBe(1);
  });
});

describe('scroll', () => {
  it('reproduces the Figma bottom-scrolled state (list top at -63 in the sheet)', () => {
    // Figma 0:110: footer ends at y 829 in a 853px list.
    const target = scrollTarget(829, THREAD_SCROLL_GEOMETRY);
    expect(THREAD_SCROLL_GEOMETRY.topInset - target).toBe(-63);
    expect(scrollTarget(488, THREAD_SCROLL_GEOMETRY)).toBe(0);
  });

  const layout: ThreadLayout = {
    rows: [
      { top: 20, height: 468 },
      { top: 504, height: 80 },
      { top: 600, height: 140 },
    ],
    footer: { top: 756, height: 73 },
  };
  const lines = [
    { inFrame: 0, typing: false },
    { inFrame: 24, typing: false },
    { inFrame: 48, typing: true },
  ];
  const duration = scrollFrames(24);
  const stops = buildScrollStops(lines, layout, TYPING_ROW_HEIGHT, footerStartFrame(lines));
  const at = (f: number) => scrollAt(f, stops, duration, THREAD_SCROLL_GEOMETRY);

  it('builds a typing stop, a reveal stop per line, and a footer stop', () => {
    expect(stops).toContainEqual({ frame: 48 - TYPING_LEAD_FRAMES, bottom: 600 + TYPING_ROW_HEIGHT });
    expect(stops).toContainEqual({ frame: 48, bottom: 740 });
    expect(stops).toContainEqual({ frame: 48 + ROW_REVEAL_FRAMES, bottom: 829 });
  });

  it('is continuous, monotonic, and settles on the final target', () => {
    expect(duration).toBe(10);
    let prev = at(-5);
    expect(prev).toBe(0);
    for (let f = -4; f < 120; f++) {
      const v = at(f);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v - prev).toBeLessThan(60);
      prev = v;
    }
    expect(at(48 + ROW_REVEAL_FRAMES + duration - 1)).toBeCloseTo(139);
    expect(at(500)).toBeCloseTo(139);
  });

  it('is a pure function of the frame', () => {
    expect(at(53)).toBe(at(53));
    expect(scrollAt(53, [...stops].reverse(), duration, THREAD_SCROLL_GEOMETRY)).toBe(at(53));
  });
});

describe('typingDot', () => {
  it('is deterministic and bounded', () => {
    for (let f = 0; f < 60; f++) {
      for (let i = 0; i < 3; i++) {
        const dot = typingDot(f, i, 24);
        expect(dot).toEqual(typingDot(f, i, 24));
        expect(dot.opacity).toBeGreaterThanOrEqual(0.3);
        expect(dot.opacity).toBeLessThanOrEqual(1);
        expect(dot.offsetY).toBeLessThanOrEqual(0);
      }
    }
  });
});
