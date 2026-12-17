import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { layerVisibility } from '../../engine/contracts';
import { BUBBLE_REVEAL_FRAMES, createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, type Project, type SceneBeat } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { BubbleMeasureLayer, sameMeasuredBubbles, type MeasuredBubbles } from './BubbleMeasureLayer';
import { MEASURE_ROOT_CLASS } from './bubbleStyle';
import { SceneBubbles } from './SceneBubbles';
import { revealProgress, revealRiseTransform } from './SpeechBubble';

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

function makePizzaSceneProject(opts: { speakerAvatars?: boolean; typing?: boolean } = {}): { project: Project; beat: SceneBeat } {
  const beat: SceneBeat = {
    id: 'agents-scene',
    type: 'scene',
    durationFrames: 184,
    plate: '',
    plateLayout: {},
    conversation: 'dinner',
    conversationStart: 0,
    speakerLabels: true,
    speakerAvatars: opts.speakerAvatars ?? false,
    characterZones: [],
  };
  const project = parseProject({
    ...createEmptyProject('pizza-stability-test'),
    participants: [
      {
        id: 'muse-a',
        kind: 'agent',
        displayName: 'Your Muse',
        ownerLabel: 'Your Muse',
        ownerAvatar: opts.speakerAvatars ? 'avatar-a' : undefined,
        color: { bubbleFill: '#DCEEE2', bubbleText: '#163222', label: '#2E6A47' },
        sceneAnchors: { '16x9': { x: 456, y: 88, align: 'right', maxWidth: 360 } },
      },
      {
        id: 'muse-b',
        kind: 'agent',
        displayName: "Dad's Muse",
        ownerLabel: "Dad's Muse",
        ownerAvatar: opts.speakerAvatars ? 'avatar-b' : undefined,
        color: { bubbleFill: '#F4DFD3', bubbleText: '#3B1D0E', label: '#8C4521' },
        sceneAnchors: { '16x9': { x: 1446, y: 90, align: 'left', maxWidth: 378 } },
      },
    ],
    assets: opts.speakerAvatars
      ? [
          { id: 'avatar-a', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
          { id: 'avatar-b', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
        ]
      : [],
    conversations: [
      {
        id: 'dinner',
        variant: 'agent-agent',
        participants: ['muse-a', 'muse-b'],
        lines: [
          { id: 'dinner-1', speaker: 'muse-a', text: 'Can Dad make Jimmy’s Pizza at 6 PM tonight?', inFrame: 5, typing: opts.typing ?? false },
          { id: 'dinner-2', speaker: 'muse-b', text: 'Calendar looks free… let me confirm with him…', inFrame: 49, typing: opts.typing ?? false },
          { id: 'dinner-3', speaker: 'muse-b', text: 'Dad’s in!', inFrame: 89, typing: false },
          { id: 'dinner-4', speaker: 'muse-a', text: 'Perfect. Booking the table now.', inFrame: 106, typing: false },
        ],
      },
    ],
    beats: [beat],
  });
  return { project, beat: project.beats[0] as SceneBeat };
}

interface BubbleSnapshot {
  left: string;
  top: string;
  width: string;
  height: string;
  opacity: string;
  transform: string;
  pillTransforms: string[];
}

function readBubbleSnapshots(container: HTMLElement): Record<string, BubbleSnapshot> {
  const out: Record<string, BubbleSnapshot> = {};
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-bubble-line]'))) {
    const id = el.dataset.bubbleLine!;
    const pillTransforms = Array.from(el.querySelectorAll<HTMLElement>('div'))
      .map((d) => d.style.transform)
      .filter(Boolean);
    out[id] = {
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height,
      opacity: el.style.opacity,
      transform: el.style.transform,
      pillTransforms,
    };
  }
  return out;
}

describe('SceneBubbles & SpeechBubble pixel-locked stability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('portals BubbleMeasureLayer directly onto document.body outside scaled/transformed ancestors', () => {
    const scaledAncestor = document.createElement('div');
    scaledAncestor.style.transform = 'scale(0.57142859) rotate(6deg)';
    document.body.appendChild(scaledAncestor);

    const measuredCalls: MeasuredBubbles[] = [];
    const root = createRoot(scaledAncestor);
    flushSync(() => {
      root.render(
        createElement(BubbleMeasureLayer, {
          specs: [
            {
              id: 'l1',
              text: 'Can Dad make Jimmy’s Pizza at 6 PM tonight?',
              label: 'Your Muse',
              maxWidth: 360,
              align: 'right',
              fill: '#DCEEE2',
              textColor: '#163222',
              labelColor: '#2E6A47',
            },
          ],
          format: '16x9',
          locale: 'en-US',
          measureKey: 'k1',
          onMeasured: (sizes) => measuredCalls.push(sizes),
        }),
      );
    });

    // The hidden measure layer MUST NOT live inside the transformed ancestor!
    expect(scaledAncestor.querySelector('[data-bubble-measure-layer]')).toBeNull();
    const portaled = document.body.querySelector<HTMLElement>('[data-bubble-measure-layer]');
    expect(portaled).not.toBeNull();
    expect(portaled?.parentElement).toBe(document.body);
    expect(portaled?.classList.contains(MEASURE_ROOT_CLASS)).toBe(true);
    expect(portaled?.style.visibility).toBe('hidden');
    expect(portaled?.style.position).toBe('fixed');
    expect(measuredCalls.length).toBeGreaterThanOrEqual(1);

    flushSync(() => root.unmount());
    expect(document.body.querySelector('[data-bubble-measure-layer]')).toBeNull();
  });

  it('keeps revealProgress strictly monotonic with zero overshoot and never emits translateY(0.00px)', () => {
    const start = 106;
    const rise = 17;
    let prev = -1;
    for (let step = 0; step <= 200; step++) {
      const f = start - 1 + step * 0.1;
      const p = revealProgress(f, start);
      expect(p).toBeGreaterThanOrEqual(prev);
      expect(p).toBeLessThanOrEqual(1);
      prev = p;

      const tr = revealRiseTransform(p, rise);
      if (tr !== undefined) {
        expect(tr).not.toBe('translateY(0.00px)');
        expect(tr).toMatch(/^translateY\([0-9]+\.[0-9]{2}px\)$/);
      }
      if (f >= start + BUBBLE_REVEAL_FRAMES - 1) {
        expect(p).toBe(1);
        expect(tr).toBeUndefined();
      }
    }
    // Fractional sub-frame right before settle (offset < 0.005 px) must not emit translateY(0.00px).
    expect(revealRiseTransform(0.9999, rise)).toBeUndefined();
  });

  it('keeps settled bubble coordinates, opacity, and transforms 100% invariant across all frames and new bubble entrances', () => {
    // Provide realistic deterministic metrics for the portaled measurement layer in jsdom.
    const boxMetrics: Record<string, { textW: number; pillH: number; labelW: number; labelH: number }> = {
      'dinner-1': { textW: 241.671875, pillH: 161.828125, labelW: 152, labelH: 32 },
      'dinner-2': { textW: 276.8125, pillH: 161.828125, labelW: 164, labelH: 32 },
      'dinner-3': { textW: 127.015625, pillH: 78.859375, labelW: 0, labelH: 0 },
      'dinner-4': { textW: 244.40625, pillH: 120.34375, labelW: 152, labelH: 32 },
    };

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const part = this.dataset.part;
      if (part === 'ruler') return domRect(1000, 1000);
      const id = this.closest<HTMLElement>('[data-bubble-id]')?.dataset.bubbleId;
      const metric = id ? boxMetrics[id] : undefined;
      if (!metric) return domRect(0, 0);
      if (part === 'pill') return domRect(metric.textW + 66, metric.pillH);
      if (part === 'label') return domRect(metric.labelW, metric.labelH);
      return domRect(0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.part === 'text') {
        const id = this.closest<HTMLElement>('[data-bubble-id]')?.dataset.bubbleId;
        const metric = id ? boxMetrics[id] : undefined;
        if (metric) return [domRect(metric.textW, 41.48)] as unknown as DOMRectList;
      }
      return [] as unknown as DOMRectList;
    });

    for (const variant of [
      { name: 'standard (Pizza Beat 3)', speakerAvatars: false, typing: false },
      { name: 'notched owner avatars + typing handoff', speakerAvatars: true, typing: true },
    ]) {
      const { project, beat } = makePizzaSceneProject(variant);
      const timeline = buildTimeline(project);
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);

      const renderAt = (frame: number) => {
        const ctx: FrameContextValue = {
          project,
          timeline,
          frame,
          fps: project.fps,
          format: FORMATS['16x9'],
          locale: 'en-US',
          mode: 'render',
          playing: false,
          layers: layerVisibility('combined'),
          assetUrl: (p) => `/${p}`,
          showPlaceholderLabels: false,
        };
        flushSync(() => {
          root.render(
            createElement(
              FrameContext.Provider,
              { value: ctx },
              createElement(SceneBubbles, { beat, frame }),
            ),
          );
        });
        return readBubbleSnapshots(host);
      };

      // Step through the whole beat, including every bubble entrance and 60+ settled frames (plus fractional sub-frames).
      const firstSettled: Record<string, BubbleSnapshot> = {};
      const settleFrames: Record<string, number> = {
        'dinner-1': 5 + BUBBLE_REVEAL_FRAMES,
        'dinner-2': 49 + BUBBLE_REVEAL_FRAMES,
        'dinner-3': 89 + BUBBLE_REVEAL_FRAMES,
        'dinner-4': 106 + BUBBLE_REVEAL_FRAMES,
      };

      const testFrames: number[] = [];
      for (let f = 0; f < 184; f++) testFrames.push(f);
      // Include fractional motion-blur sub-frames around entrances and across settled holds (:13 = beat f120).
      for (const f of [14.25, 14.5, 58.5, 115.25, 120.0, 120.125, 120.25, 132.5, 150.75, 170.5]) {
        testFrames.push(f);
      }

      for (const f of testFrames) {
        const snap = renderAt(f);
        for (const [id, settledAt] of Object.entries(settleFrames)) {
          if (f < settledAt) continue;
          const cur = snap[id];
          expect(cur, `${variant.name}: ${id} missing at f=${f}`).toBeDefined();
          expect(cur!.opacity, `${variant.name}: ${id} opacity drifted at f=${f}`).toBe('1');
          expect(cur!.transform, `${variant.name}: ${id} transform non-empty at f=${f}`).toBe('');
          expect(cur!.pillTransforms, `${variant.name}: ${id} inner pill transform non-empty at f=${f}`).toEqual([]);

          if (!firstSettled[id]) {
            firstSettled[id] = cur!;
          } else {
            expect(cur, `${variant.name}: ${id} shifted at f=${f}`).toEqual(firstSettled[id]);
          }
        }
      }

      expect(Object.keys(firstSettled).sort()).toEqual(['dinner-1', 'dinner-2', 'dinner-3', 'dinner-4']);
      flushSync(() => root.unmount());
      host.remove();
    }
  });

  it('sameMeasuredBubbles detects identical vs shifted measurements accurately', () => {
    const a: MeasuredBubbles = {
      l1: { lineId: 'l1', width: 300, height: 120, pillWidth: 300, pillHeight: 82, labelHeight: 38 },
    };
    const b: MeasuredBubbles = {
      l1: { lineId: 'l1', width: 300, height: 120, pillWidth: 300, pillHeight: 82, labelHeight: 38 },
    };
    const c: MeasuredBubbles = {
      l1: { lineId: 'l1', width: 300, height: 121, pillWidth: 300, pillHeight: 82, labelHeight: 39 },
    };
    expect(sameMeasuredBubbles(a, b)).toBe(true);
    expect(sameMeasuredBubbles(a, c)).toBe(false);
    expect(sameMeasuredBubbles(a, {})).toBe(false);
  });
});
