import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import type { Participant } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { layoutBubbles } from '../layout/bubbleLayout';
import { measureBlocks, snapLayoutUnit } from './BubbleMeasureLayer';
import { bubbleMetrics } from './metrics';

interface MockBox {
  id: string;
  notched?: boolean;
  textWidths: number[];
  pillHeight: number;
  labelWidth?: number;
  labelHeight?: number;
}

function domRect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({ width, height }),
  } as DOMRect;
}

/**
 * Simulates Chromium's float32-transformed `getBoundingClientRect()` when an ancestor applies
 * `transform: scale(scaleX, scaleY)` around a non-zero origin (such as TransitionWrap's 50% 50%
 * lens-warp origin or the editor stage zoom).
 */
function transformedFloat32(unscaled: number, scale: number, originOffset = 411): number {
  const top = Math.fround(originOffset);
  const bottom = Math.fround(top + Math.fround(unscaled * Math.fround(scale)));
  return bottom - top;
}

function buildMeasureRoot(boxes: MockBox[], scaleX: number, scaleY = scaleX, rulerHeight?: number): HTMLElement {
  const root = document.createElement('div');
  const ruler = document.createElement('div');
  ruler.dataset.part = 'ruler';
  const rw = Math.fround(1000 * Math.fround(scaleX));
  const rh = rulerHeight !== undefined ? rulerHeight : Math.fround(1000 * Math.fround(scaleY));
  ruler.getBoundingClientRect = () => domRect(rw, rh);
  root.appendChild(ruler);

  for (const box of boxes) {
    const node = document.createElement('div');
    node.dataset.bubbleId = box.id;
    if (box.notched) node.dataset.notched = '1';

    if (box.labelWidth !== undefined && box.labelHeight !== undefined) {
      const label = document.createElement('div');
      label.dataset.part = 'label';
      const lw = transformedFloat32(box.labelWidth, scaleX, 312);
      const lh = transformedFloat32(box.labelHeight, scaleY, 411);
      label.getBoundingClientRect = () => domRect(lw, lh);
      node.appendChild(label);
    }

    const pill = document.createElement('div');
    pill.dataset.part = 'pill';
    const ph = transformedFloat32(box.pillHeight, scaleY, 449);
    pill.getBoundingClientRect = () => domRect(0, ph);

    const text = document.createElement('span');
    text.dataset.part = 'text';
    text.getClientRects = () =>
      box.textWidths.map((tw) => domRect(transformedFloat32(tw, scaleX, 200), 41)) as unknown as DOMRectList;
    pill.appendChild(text);
    node.appendChild(pill);
    root.appendChild(node);
  }
  return root;
}

describe('BubbleMeasureLayer.measureBlocks scale invariance', () => {
  it('snaps float32 division noise back to Chromium 1/64 px LayoutUnits', () => {
    // Exact Chromium lens-warp f192 float32 artifacts observed on family-dinner-pizza 16x9:
    expect(snapLayoutUnit(32.00001046752898)).toBe(32);
    expect(snapLayoutUnit(161.82810480260912)).toBe(161.828125);
    expect(snapLayoutUnit(78.85937259340294)).toBe(78.859375);
    expect(snapLayoutUnit(120.34373869800602)).toBe(120.34375);
    expect(snapLayoutUnit(241.6719057717314)).toBe(241.671875);
  });

  it('produces bit-for-bit identical measurements and stacked bubble rects under lens-warp scales vs settled scale=1', () => {
    const m = bubbleMetrics('16x9');
    const boxes: MockBox[] = [
      { id: 'dinner-1', textWidths: [241.671875, 224.5, 238.125], pillHeight: 161.828125, labelWidth: 152, labelHeight: 32 },
      { id: 'dinner-2', textWidths: [276.8125, 250.25, 271.5], pillHeight: 161.828125, labelWidth: 164, labelHeight: 32 },
      { id: 'dinner-3', textWidths: [127.015625], pillHeight: 78.859375 },
      { id: 'dinner-4', textWidths: [244.40625, 212.75], pillHeight: 120.34375, labelWidth: 152, labelHeight: 32 },
      { id: 'notched-1', notched: true, textWidths: [210.5], pillHeight: 132.5, labelWidth: 140, labelHeight: 32 },
    ];

    const settled = measureBlocks(buildMeasureRoot(boxes, 1), m);

    const museA: Participant = {
      id: 'muse-a',
      kind: 'agent',
      displayName: 'Your Muse',
      ownerLabel: 'Your Muse',
      color: { bubbleFill: '#DCEEE2', bubbleText: '#163222', label: '#2E6A47' },
      sceneAnchors: { '16x9': { x: 456, y: 88, align: 'right', maxWidth: 360 } },
    };
    const museB: Participant = {
      id: 'muse-b',
      kind: 'agent',
      displayName: "Dad's Muse",
      ownerLabel: "Dad's Muse",
      color: { bubbleFill: '#F4DFD3', bubbleText: '#3B1D0E', label: '#8C4521' },
      sceneAnchors: { '16x9': { x: 1446, y: 90, align: 'left', maxWidth: 378 } },
    };
    const lines: ResolvedLine[] = [
      { id: 'dinner-1', index: 0, speaker: museA, text: 'a', inFrame: 5, outFrame: 184, typing: false },
      { id: 'dinner-2', index: 1, speaker: museB, text: 'b', inFrame: 49, outFrame: 184, typing: false },
      { id: 'dinner-3', index: 2, speaker: museB, text: 'c', inFrame: 89, outFrame: 184, typing: false },
      { id: 'dinner-4', index: 3, speaker: museA, text: 'd', inFrame: 106, outFrame: 184, typing: false },
    ];
    const settledRects = layoutBubbles({
      lines,
      sizes: Object.values(settled),
      format: FORMATS['16x9'],
      participants: [museA, museB],
    });

    // Sweep typical TransitionWrap lens-warp and editor stage-zoom scales.
    for (const scale of [0.33333334, 0.4321, 0.57142859, 0.61803399, 0.72, 0.85, 1.25, 1.65, 1.75, 2.05]) {
      const scaled = measureBlocks(buildMeasureRoot(boxes, scale), m);
      expect(scaled).toEqual(settled);

      const scaledRects = layoutBubbles({
        lines,
        sizes: Object.values(scaled),
        format: FORMATS['16x9'],
        participants: [museA, museB],
      });
      expect(scaledRects).toEqual(settledRects);
    }
  });

  it('handles non-uniform X/Y scale and legacy zero-height rulers cleanly', () => {
    const m = bubbleMetrics('16x9');
    const boxes: MockBox[] = [
      { id: 'l1', textWidths: [200.25], pillHeight: 120.5, labelWidth: 140, labelHeight: 32 },
    ];
    const settled = measureBlocks(buildMeasureRoot(boxes, 1, 1), m);
    expect(measureBlocks(buildMeasureRoot(boxes, 0.57142859, 0.73), m)).toEqual(settled);
    expect(measureBlocks(buildMeasureRoot(boxes, 0.57142859, 0.57142859, 0), m)).toEqual(settled);
  });
});
