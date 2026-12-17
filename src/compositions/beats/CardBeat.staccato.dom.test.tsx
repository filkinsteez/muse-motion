import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { motionSpans } from '../../../server/render/motionBlur';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { CARD_REVEALS, parseProject, type CardBeat, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { Sequence } from '../Sequence';
import {
  CARD_BASE_FONT_PX,
  CARD_STACCATO_RISE_EM,
  evaluateStaccatoReveal,
  staccatoRevealTiming,
} from './CardBeat';

function makeStaccatoProject(cardOverrides: Partial<CardBeat> = {}, extra: Partial<Project> = {}): Project {
  const base = createEmptyProject('staccato-reveal-test');
  const card: CardBeat = {
    id: 'staccato-card',
    type: 'card',
    durationFrames: 72,
    text: 'Words arrive\none after another',
    background: '#FFFFFF',
    color: '#111112',
    fadeInFrames: 18,
    reveal: 'staccato',
    ...cardOverrides,
  };
  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    beats: [card],
    ...extra,
  });
}

function renderSequence(
  project: Project,
  frame: number,
  opts: { layer?: LayerId; format?: FormatId } = {},
): string {
  const timeline = buildTimeline(project);
  const ctx: FrameContextValue = {
    project,
    timeline,
    frame,
    fps: project.fps,
    format: FORMATS[opts.format ?? '16x9'],
    locale: project.defaultLocale,
    mode: 'render',
    playing: false,
    layers: layerVisibility(opts.layer ?? 'combined'),
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabels: false,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <Sequence />
    </FrameContext.Provider>,
  );
}

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('CardBeat reveal: staccato (Docs/5f7768a4 1:1 preset)', () => {
  it('exposes staccato in CARD_REVEALS and computes exact 2f stagger + 10f settle at 24fps', () => {
    expect(CARD_REVEALS).toContain('staccato');

    // Reference 5-word headline over 18 frames at 24fps → exact 2f stagger, 10f exponential settle
    const ref = staccatoRevealTiming(5, 18, 24);
    expect(ref.wordStagger).toBeCloseTo(2, 6);
    expect(ref.wordDur).toBeCloseTo(10, 6);

    // Proportional scaling always finishes exact wordSpan
    for (const [words, span] of [
      [1, 12],
      [3, 14],
      [3, 16],
      [9, 26],
      [11, 16],
      [11, 30],
    ] as const) {
      const t = staccatoRevealTiming(words, span, 24);
      expect((words - 1) * t.wordStagger + t.wordDur).toBeCloseTo(span, 6);
    }

    // Strictly binary opacity across sub-frames and exact ~0.63× per-frame decay
    expect(evaluateStaccatoReveal(1.999, 2, 10, 40)).toEqual({ opacity: 0, risePx: 40 });
    const atPop = evaluateStaccatoReveal(2, 2, 10, 40);
    const atF1 = evaluateStaccatoReveal(3, 2, 10, 40);
    const atF2 = evaluateStaccatoReveal(4, 2, 10, 40);
    const atEnd = evaluateStaccatoReveal(12, 2, 10, 40);
    expect(atPop).toEqual({ opacity: 1, risePx: 40 });
    expect(atF1.opacity).toBe(1);
    expect(atF1.risePx / atPop.risePx).toBeCloseTo(0.626, 2);
    expect(atF2.opacity).toBe(1);
    expect(atF2.risePx / atPop.risePx).toBeCloseTo(0.391, 2);
    expect(atEnd).toEqual({ opacity: 1, risePx: 0 });
  });

  it('pops each word in at strictly binary opacity (0 or 1 — zero fade) with unclipped upward Y-snap every 2 frames', () => {
    const project = makeStaccatoProject();
    const scale16x9 = Math.sqrt(1920 / 1080);
    const fontSize = Math.round(CARD_BASE_FONT_PX * scale16x9);
    const expectedPopRisePx = Math.round(fontSize * CARD_STACCATO_RISE_EM);

    const expectedPopFrames = [0, 2, 4, 6, 8];

    // Check EVERY frame across the entire 18-frame reveal: zero fractional opacities, zero clip-path
    for (let f = 0; f < 18; f++) {
      const html = renderSequence(project, f, { format: '16x9' });
      expect(html).not.toContain('clip-path');
      const doc = parseHtml(html);
      const words = Array.from(doc.querySelectorAll<HTMLElement>('[data-muse-card-word]'));
      expect(words.map((el) => el.textContent)).toEqual(['Words', 'arrive', 'one', 'after', 'another']);

      words.forEach((el, idx) => {
        const popFrame = expectedPopFrames[idx]!;
        const op = el.style.opacity;
        expect(op === '0' || op === '1').toBe(true);
        expect(op).toBe(f >= popFrame ? '1' : '0');
        expect(el.style.overflow).toBe('visible');

        if (f === popFrame) {
          expect(el.style.transform).toBe(`translateY(${expectedPopRisePx}px)`);
        } else if (f > popFrame && f < popFrame + 10) {
          const yMatch = el.style.transform.match(/^translateY\(([0-9.]+)px\)$/);
          expect(yMatch).not.toBeNull();
          const y = Number(yMatch![1]);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(expectedPopRisePx);
        } else if (f >= popFrame + 10) {
          expect(el.style.transform).toBe('');
        }
      });
    }

    // Frame 18 (settled): plain text at opacity 1 with zero word wrappers or transforms
    const settledHtml = renderSequence(project, 18, { format: '16x9' });
    const settledP = parseHtml(settledHtml).querySelector<HTMLElement>('[data-muse-card-text="staccato-card"]')!;
    expect(settledP.style.opacity).toBe('1');
    expect(settledP.style.transform).toBe('');
    expect(settledP.querySelectorAll('[data-muse-card-word]')).toHaveLength(0);
  });

  it('holds each word state across motion-blur sub-frames so a shutter-averaged frame never ghosts a pop-on', () => {
    const project = makeStaccatoProject();
    const wordStates = (frame: number) =>
      Array.from(parseHtml(renderSequence(project, frame, { format: '16x9' })).querySelectorAll<HTMLElement>('[data-muse-card-word]')).map(
        (el) => [el.style.opacity, el.style.transform],
      );

    for (let f = 0; f < 17; f++) {
      const center = wordStates(f);
      for (const offset of [-0.25, -0.1, 0.1, 0.25]) {
        if (f + offset < 0) continue;
        expect(wordStates(f + offset)).toEqual(center);
      }
    }
  });

  it('starts the reveal at revealStartFrame with the same 2f stagger, snap, and settle', () => {
    const base = makeStaccatoProject();
    const delayed = makeStaccatoProject({ revealStartFrame: 8 });
    const words = (project: Project, frame: number) =>
      Array.from(parseHtml(renderSequence(project, frame, { format: '16x9' })).querySelectorAll<HTMLElement>('[data-muse-card-word]')).map(
        (el) => [el.style.opacity, el.style.transform],
      );

    for (let f = 0; f < 8; f++) {
      expect(words(delayed, f).every(([opacity]) => opacity === '0')).toBe(true);
    }
    for (let f = 0; f < 18; f++) {
      expect(words(delayed, f + 8)).toEqual(words(base, f));
    }
    const settled = parseHtml(renderSequence(delayed, 26, { format: '16x9' }));
    expect(settled.querySelectorAll('[data-muse-card-word]')).toHaveLength(0);

    const floatProject = makeStaccatoProject({ reveal: 'words', revealStartFrame: 8 });
    const fadeIn = motionSpans(floatProject, buildTimeline(floatProject), 'combined', 'en-US').find((s) => s.reason === 'card fade-in');
    expect(fadeIn).toMatchObject({ from: 8, to: 26 });
  });

  it('composes cleanly with fadeOut, {{cycle}}, and inline {{plate}} pills without introducing reveal fade', () => {
    const project = makeStaccatoProject(
      {
        text: 'Introducing {{plate}} {{cycle}} Spaces',
        plate: 'pill-img',
        plateStyle: 'inline',
        fadeInFrames: 16,
        cycleWords: { words: ['Shared', 'Family'], startFrame: 24, holdFrames: 12, transitionFrames: 8 },
        fadeOut: { startFrame: 48, durationFrames: 12, scaleTo: 0.94 },
      },
      {
        assets: [{ id: 'pill-img', kind: 'image', path: 'assets/pill.png', width: 640, height: 360, source: { type: 'generated' } }],
      },
    );

    // Frame 0: word 0 popped at opacity 1; inline plate (idx 1), cycle slot (idx 2), word 3 at opacity 0 (zero intermediate alpha)
    const doc0 = parseHtml(renderSequence(project, 0, { format: '16x9' }));
    const words0 = Array.from(doc0.querySelectorAll<HTMLElement>('[data-muse-card-word]'));
    expect(words0.map((w) => [w.textContent, w.style.opacity])).toEqual([
      ['Introducing', '1'],
      ['Spaces', '0'],
    ]);
    const pill0 = doc0.querySelector<HTMLElement>('[data-muse-card-plate="staccato-card"]')!;
    expect(pill0.style.opacity).toBe('0');

    // Frame 3: inline plate (start = 2.0) snapped to exact opacity 1
    const doc3 = parseHtml(renderSequence(project, 3, { format: '16x9' }));
    const pill3 = doc3.querySelector<HTMLElement>('[data-muse-card-plate="staccato-card"]')!;
    expect(pill3.style.opacity).toBe('1');

    // Frame 54 (mid fadeOut): headline smoothly dissolves + scales down
    const doc54 = parseHtml(renderSequence(project, 54, { format: '16x9' }));
    const p54 = doc54.querySelector<HTMLElement>('[data-muse-card-text="staccato-card"]')!;
    expect(parseFloat(p54.style.opacity)).toBeCloseTo(0.5, 2);
    expect(p54.style.transform).toContain('scale(');

    // Frame 60 (end of fadeOut): fully dissolved
    const doc60 = parseHtml(renderSequence(project, 60, { format: '16x9' }));
    const p60 = doc60.querySelector<HTMLElement>('[data-muse-card-text="staccato-card"]')!;
    expect(p60.style.opacity).toBe('0');

    // Motion blur omits 'card fade-in' for staccato, while keeping 'card cycle' and 'card fade-out' intact
    const tl = buildTimeline(project);
    const reasons = motionSpans(project, tl, 'combined', 'en-US').map((s) => s.reason);
    expect(reasons).not.toContain('card fade-in');
    expect(reasons).toContain('card cycle');
    expect(reasons).toContain('card fade-out');
  });
});
