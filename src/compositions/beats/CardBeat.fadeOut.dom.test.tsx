import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOTION_BLUR, motionSpans, movingFrames } from '../../../server/render/motionBlur';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, safeParseProject, type CardBeat, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { Sequence } from '../Sequence';
import { CARD_FADEOUT_DEFAULT_SCALE, evaluateCardFadeOut } from './CardBeat';

function makeFadeOutProject(cardOverrides: Partial<CardBeat> = {}, extra: Partial<Project> = {}): Project {
  const base = createEmptyProject('shared-spaces-intro');
  const card: CardBeat = {
    id: 'intro-card',
    type: 'card',
    durationFrames: 96,
    text: 'Introducing Shared Spaces',
    background: '#FFFFFF',
    color: '#111112',
    fadeInFrames: 16,
    reveal: 'words',
    fadeOut: {
      startFrame: 32,
      durationFrames: 16,
    },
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

describe('CardBeat.fadeOut schema', () => {
  it('parses full, minimal, and zero-duration fadeOut configs and rejects invalid fields', () => {
    const full = makeFadeOutProject({
      fadeOut: { startFrame: 30, durationFrames: 18, scaleTo: 0.94 },
    });
    expect((full.beats[0] as CardBeat).fadeOut).toEqual({
      startFrame: 30,
      durationFrames: 18,
      scaleTo: 0.94,
    });

    const minimal = makeFadeOutProject({
      fadeOut: { startFrame: 24, durationFrames: 12 },
    });
    expect((minimal.beats[0] as CardBeat).fadeOut).toEqual({
      startFrame: 24,
      durationFrames: 12,
    });

    const instantCut = makeFadeOutProject({
      fadeOut: { startFrame: 24, durationFrames: 0 },
    });
    expect((instantCut.beats[0] as CardBeat).fadeOut).toEqual({
      startFrame: 24,
      durationFrames: 0,
    });

    const withFadeOut = (fadeOut: unknown) => ({
      id: 'bad-fadeout',
      name: 'Bad FadeOut',
      beats: [
        {
          id: 'c1',
          type: 'card',
          durationFrames: 72,
          text: 'Introducing Shared Spaces',
          background: '#FFFFFF',
          color: '#111112',
          fadeOut,
        },
      ],
    });

    for (const bad of [
      { startFrame: -1, durationFrames: 12 },
      { startFrame: 20, durationFrames: -4 },
      { startFrame: 12.5, durationFrames: 12 },
      { startFrame: 20, durationFrames: 6.5 },
      { startFrame: 20, durationFrames: 12, scaleTo: 0 },
      { startFrame: 20, durationFrames: 12, scaleTo: -0.5 },
      { startFrame: 20, durationFrames: 12, scaleTo: 2.5 },
      { startFrame: 20 },
      { durationFrames: 12 },
    ]) {
      expect(safeParseProject(withFadeOut(bad)).ok).toBe(false);
    }
  });
});

describe('evaluateCardFadeOut deterministic math', () => {
  it('interpolates opacity and subtle scale monotonically across fractional sub-frames and clamps cleanly', () => {
    expect(evaluateCardFadeOut(undefined, 50)).toEqual({ progress: 0, opacity: 1, scale: 1 });

    const cfg = { startFrame: 32, durationFrames: 16 };

    // Before and at startFrame: untouched
    expect(evaluateCardFadeOut(cfg, 0)).toEqual({ progress: 0, opacity: 1, scale: 1 });
    expect(evaluateCardFadeOut(cfg, 32)).toEqual({ progress: 0, opacity: 1, scale: 1 });

    // Exact midpoint (easeInOutCubic(0.5) === 0.5)
    const mid = evaluateCardFadeOut(cfg, 40);
    expect(mid.progress).toBeCloseTo(0.5, 6);
    expect(mid.opacity).toBeCloseTo(0.5, 6);
    expect(mid.scale).toBeCloseTo((1 + CARD_FADEOUT_DEFAULT_SCALE) / 2, 6);

    // Fractional sub-frames advance strictly monotonically for 180° motion blur
    const subA = evaluateCardFadeOut(cfg, 39.75);
    const subB = evaluateCardFadeOut(cfg, 40.0);
    const subC = evaluateCardFadeOut(cfg, 40.25);
    expect(subA.progress).toBeLessThan(subB.progress);
    expect(subB.progress).toBeLessThan(subC.progress);
    expect(subA.opacity).toBeGreaterThan(subB.opacity);
    expect(subB.opacity).toBeGreaterThan(subC.opacity);
    expect(subA.scale).toBeGreaterThan(subB.scale);
    expect(subB.scale).toBeGreaterThan(subC.scale);

    // At and past end: fully faded to 0 at target scale
    expect(evaluateCardFadeOut(cfg, 48)).toEqual({ progress: 1, opacity: 0, scale: CARD_FADEOUT_DEFAULT_SCALE });
    expect(evaluateCardFadeOut(cfg, 80)).toEqual({ progress: 1, opacity: 0, scale: CARD_FADEOUT_DEFAULT_SCALE });
  });

  it('supports custom scaleTo and zero-frame instant fadeOut', () => {
    const custom = evaluateCardFadeOut({ startFrame: 10, durationFrames: 10, scaleTo: 0.9 }, 15);
    expect(custom.opacity).toBeCloseTo(0.5, 6);
    expect(custom.scale).toBeCloseTo(0.95, 6);

    const instant = { startFrame: 20, durationFrames: 0, scaleTo: 0.92 };
    expect(evaluateCardFadeOut(instant, 19.9)).toEqual({ progress: 0, opacity: 1, scale: 1 });
    expect(evaluateCardFadeOut(instant, 20)).toEqual({ progress: 1, opacity: 0, scale: 0.92 });
  });
});

describe('CardBeat.fadeOut DOM rendering', () => {
  it('softly dissolves and scales down the headline with reveal: words while a 3D deviceOverlay phone rises over it', () => {
    const project = makeFadeOutProject(
      {
        reveal: 'words',
        fadeInFrames: 16,
        fadeOut: { startFrame: 32, durationFrames: 16 },
      },
      {
        deviceOverlays: [
          {
            id: 'intro-phone',
            label: 'Intro Phone',
            enabled: true,
            startFrame: 28,
            durationFrames: 68,
            device: { kind: 'webgl3d', finish: 'natural-titanium' },
            entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
            layout: { '16x9': { cx: 960, cy: 540, height: 860 } },
            screen: [{ kind: 'placeholder', atFrame: 0, title: 'Shared Space' }],
            screenStartFrame: 24,
          },
        ],
      },
    );

    // Frame 24: headline settled at full opacity, no fade-out scale, phone not yet mounted
    const doc24 = parseHtml(renderSequence(project, 24));
    const p24 = doc24.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(p24.textContent).toBe('Introducing Shared Spaces');
    expect(p24.style.opacity).toBe('1');
    expect(p24.style.transform).toBe('');
    expect(doc24.querySelector('[data-device-overlay="intro-phone"]')).toBeNull();

    // Frame 40: midpoint of fadeOut (p = 0.5 -> opacity 0.5, scale 0.98) with rising 3D phone layered above
    const doc40 = parseHtml(renderSequence(project, 40));
    const p40 = doc40.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(p40.style.opacity).toBe('0.5');
    expect(p40.style.transform).toBe('scale(0.98)');
    expect(p40.style.transformOrigin).toBe('center center');
    expect(doc40.querySelector('[data-device-overlay="intro-phone"]')).not.toBeNull();

    // Fractional sub-frame 40.25: further faded and scaled than 40.0
    const doc40Sub = parseHtml(renderSequence(project, 40.25));
    const p40Sub = doc40Sub.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(parseFloat(p40Sub.style.opacity)).toBeLessThan(0.5);
    const scaleSub = Number(p40Sub.style.transform.match(/scale\(([0-9.]+)\)/)?.[1]);
    expect(scaleSub).toBeLessThan(0.98);
    expect(scaleSub).toBeGreaterThan(0.96);

    // Frame 56: headline completely dissolved behind settled phone while white card background remains intact
    const html56 = renderSequence(project, 56);
    const doc56 = parseHtml(html56);
    const p56 = doc56.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(p56.style.opacity).toBe('0');
    expect(p56.style.transform).toBe('scale(0.96)');
    expect(html56).toContain('background:#FFFFFF');
    expect(doc56.querySelector('[data-device-overlay="intro-phone"]')).not.toBeNull();
  });

  it('works cleanly with reveal: fade (including overlapping rise + recession) and reveal: none', () => {
    // reveal: fade where fadeOut overlaps the tail of fadeInFrames
    const overlapFade = makeFadeOutProject({
      reveal: 'fade',
      fadeInFrames: 20,
      fadeOut: { startFrame: 8, durationFrames: 12, scaleTo: 0.94 },
    });
    const docOverlap = parseHtml(renderSequence(overlapFade, 10));
    const pOverlap = docOverlap.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(pOverlap.style.transform).toMatch(/^translateY\([0-9.]+px\) scale\([0-9.]+\)$/);
    const opOverlap = parseFloat(pOverlap.style.opacity);
    expect(opOverlap).toBeGreaterThan(0);
    expect(opOverlap).toBeLessThan(1);

    // Once fadeOut finishes on reveal: fade, opacity is 0
    const docEnd = parseHtml(renderSequence(overlapFade, 24));
    const pEnd = docEnd.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(pEnd.style.opacity).toBe('0');
    expect(pEnd.style.transform).toBe('scale(0.94)');

    // reveal: none with scaleTo: 1 omits redundant scale transform
    const noneReveal = makeFadeOutProject({
      reveal: 'none',
      fadeOut: { startFrame: 20, durationFrames: 10, scaleTo: 1 },
    });
    const pNoneBefore = parseHtml(renderSequence(noneReveal, 10)).querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(pNoneBefore.style.opacity).toBe('1');
    expect(pNoneBefore.style.transform).toBe('');

    const pNoneMid = parseHtml(renderSequence(noneReveal, 25)).querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(pNoneMid.style.opacity).toBe('0.5');
    expect(pNoneMid.style.transform).toBe('');

    const pNoneAfter = parseHtml(renderSequence(noneReveal, 30)).querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    expect(pNoneAfter.style.opacity).toBe('0');
  });

  it('composes cleanly with cycleWords while keeping the kinetic slot intact during fadeOut', () => {
    const cycleFade = makeFadeOutProject({
      text: 'One space for all your {{cycle}}.',
      reveal: 'words',
      fadeInFrames: 12,
      cycleWords: {
        words: ['plans', 'ideas', 'recipes'],
        startFrame: 20,
        holdFrames: 10,
        transitionFrames: 8,
        easing: 'linear',
      },
      fadeOut: { startFrame: 34, durationFrames: 16, scaleTo: 0.95 },
    });

    // At frame 42: exact midpoint of fadeOut (p = 0.5 -> opacity 0.5, scale 0.975) AND mid-cycle transition 'ideas' -> 'recipes' (38..46)
    const doc42 = parseHtml(renderSequence(cycleFade, 42));
    const p42 = doc42.querySelector<HTMLElement>('[data-muse-card-text="intro-card"]')!;
    const slot42 = doc42.querySelector<HTMLElement>('[data-muse-card-cycle="intro-card"]')!;

    expect(p42.style.opacity).toBe('0.5');
    expect(p42.style.transform).toBe('scale(0.975)');
    expect(slot42).not.toBeNull();
    expect(slot42.getAttribute('data-muse-card-cycle-state')).toBe('transitioning');
    expect(slot42.querySelector('[data-muse-card-cycle-word="outgoing"]')?.textContent).toBe('ideas');
    expect(slot42.querySelector('[data-muse-card-cycle-word="incoming"]')?.textContent).toBe('recipes');
  });
});

describe('CardBeat.fadeOut motion blur integration', () => {
  it('emits card fade-out span on combined layer, isolates phone/bubbles, and marks moving frames accurately', () => {
    const project = makeFadeOutProject(
      {
        fadeInFrames: 12,
        fadeOut: { startFrame: 32, durationFrames: 16 },
      },
      {
        beats: [
          {
            id: 'lead-card',
            type: 'card',
            durationFrames: 24,
            text: 'Lead',
            background: '#FFFFFF',
            color: '#111112',
            fadeInFrames: 0,
            reveal: 'none',
          },
          {
            id: 'intro-card',
            type: 'card',
            durationFrames: 96,
            text: 'Introducing Shared Spaces',
            background: '#FFFFFF',
            color: '#111112',
            fadeInFrames: 12,
            reveal: 'words',
            fadeOut: { startFrame: 32, durationFrames: 16 },
          },
        ],
      },
    );
    const timeline = buildTimeline(project);

    // Beat starts at frame 24 -> fade-in [24, 36], fade-out [56, 72]
    const expected = [
      { beatId: 'intro-card', reason: 'card fade-in', from: 24, to: 36 },
      { beatId: 'intro-card', reason: 'card fade-out', from: 56, to: 72 },
    ];
    expect(motionSpans(project, timeline, 'combined', 'en-US')).toEqual(expected);
    expect(motionSpans(project, timeline, 'phone', 'en-US')).toEqual([]);
    expect(motionSpans(project, timeline, 'bubbles', 'en-US')).toEqual([]);

    const allFrames = Array.from({ length: timeline.durationFrames }, (_, i) => i);
    const moving = movingFrames(timeline, expected, allFrames, DEFAULT_MOTION_BLUR);
    // Static hold between fade-in and fade-out stays crisp; fade-out frames get motion blur; settled frames stay crisp
    expect(moving.has(46)).toBe(false);
    expect(moving.has(56)).toBe(true);
    expect(moving.has(64)).toBe(true);
    expect(moving.has(72)).toBe(true);
    expect(moving.has(85)).toBe(false);
  });

  it('clips fade-out spans to beat duration and omits zero-duration or out-of-range fade-outs', () => {
    const clipped = makeFadeOutProject({
      durationFrames: 48,
      fadeInFrames: 0,
      reveal: 'none',
      fadeOut: { startFrame: 40, durationFrames: 20 },
    });
    expect(motionSpans(clipped, buildTimeline(clipped), 'combined', 'en-US')).toEqual([
      { beatId: 'intro-card', reason: 'card fade-out', from: 40, to: 48 },
    ]);

    const zeroDur = makeFadeOutProject({
      fadeInFrames: 0,
      reveal: 'none',
      fadeOut: { startFrame: 30, durationFrames: 0 },
    });
    expect(motionSpans(zeroDur, buildTimeline(zeroDur), 'combined', 'en-US')).toEqual([]);

    const pastEnd = makeFadeOutProject({
      durationFrames: 48,
      fadeInFrames: 0,
      reveal: 'none',
      fadeOut: { startFrame: 48, durationFrames: 12 },
    });
    expect(motionSpans(pastEnd, buildTimeline(pastEnd), 'combined', 'en-US')).toEqual([]);
  });
});
