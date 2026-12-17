import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { motionSpans, movingFrames, DEFAULT_MOTION_BLUR } from '../../../server/render/motionBlur';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, safeParseProject, type CardBeat, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { validate } from '../../engine/validate';
import { Sequence } from '../Sequence';
import {
  CARD_CYCLE_TRAVEL_PCT,
  cardCycleWindows,
  estimateCycleWordWidthPx,
  evaluateCardCycle,
  resolveCardCycleSchedule,
  stripCycleToken,
} from './CardBeat';

const STORYBOARD_WORDS = ['plans', 'ideas', 'recipes', 'goals', 'links'];

function makeCycleCardProject(cardOverrides: Partial<CardBeat> = {}): Project {
  const base = createEmptyProject('shared-spaces-cycle');
  const card: CardBeat = {
    id: 'cycle-card',
    type: 'card',
    durationFrames: 120,
    text: 'One shared space for all your {{cycle}}.',
    background: '#FFFFFF',
    color: '#111112',
    fadeInFrames: 16,
    reveal: 'words',
    cycleWords: {
      words: STORYBOARD_WORDS,
      startFrame: 24,
      holdFrames: 12,
      transitionFrames: 8,
      easing: 'easeInOutCubic',
      direction: 'up',
    },
    ...cardOverrides,
  };

  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    assets: [
      {
        id: 'closing-clip',
        kind: 'video',
        path: 'assets/plates/closing.mov',
        width: 1920,
        height: 1080,
        fps: 24,
        frameCount: 120,
        source: { type: 'generated' },
      },
      {
        id: 'muses-clip',
        kind: 'video',
        path: 'assets/plates/muses.mov',
        width: 1920,
        height: 1080,
        fps: 24,
        frameCount: 120,
        source: { type: 'generated' },
      },
    ],
    beats: [card],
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
    frameSources: {
      'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 120 },
      'muses-clip': { urlPattern: '/cache/frames/muses/{frame}.jpg', frameCount: 120 },
    },
    showPlaceholderLabels: false,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <Sequence />
    </FrameContext.Provider>,
  );
}

function parseSlotHtml(html: string): DOMParser extends never ? never : Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('CardBeat.cycleWords schema', () => {
  it('parses full and minimal cycleWords configurations and rejects invalid fields', () => {
    const full = makeCycleCardProject({
      cycleWords: {
        words: STORYBOARD_WORDS,
        startFrame: 20,
        holdFrames: 10,
        transitionFrames: 8,
        easing: 'easeOutQuint',
        direction: 'down',
        color: '#5D34B8',
      },
    });
    const beat = full.beats[0] as CardBeat;
    expect(beat.cycleWords).toEqual({
      words: STORYBOARD_WORDS,
      startFrame: 20,
      holdFrames: 10,
      transitionFrames: 8,
      easing: 'easeOutQuint',
      direction: 'down',
      color: '#5D34B8',
    });

    const minimal = parseProject({
      id: 'min-cycle',
      name: 'Minimal Cycle',
      beats: [
        {
          id: 'c1',
          type: 'card',
          durationFrames: 72,
          text: 'All your {{cycle}}.',
          background: '#FFFFFF',
          color: '#111112',
          cycleWords: { words: ['plans', 'ideas'] },
        },
      ],
    });
    expect((minimal.beats[0] as CardBeat).cycleWords).toEqual({ words: ['plans', 'ideas'] });

    const withCycle = (cw: unknown) => ({
      id: 'bad-cycle',
      name: 'Bad Cycle',
      beats: [
        {
          id: 'c1',
          type: 'card',
          durationFrames: 72,
          text: 'All your {{cycle}}.',
          background: '#FFFFFF',
          color: '#111112',
          cycleWords: cw,
        },
      ],
    });

    for (const bad of [
      { words: [] },
      { words: [''] },
      { words: ['plans', 'ideas'], startFrame: -1 },
      { words: ['plans', 'ideas'], holdFrames: -2 },
      { words: ['plans', 'ideas'], transitionFrames: 4.5 },
      { words: ['plans', 'ideas'], direction: 'left' },
      { words: ['plans', 'ideas'], easing: 'bounce' },
    ]) {
      expect(safeParseProject(withCycle(bad)).ok).toBe(false);
    }
  });
});

describe('CardBeat kinetic word-cycling schedule & interpolation', () => {
  it('computes transition windows and interpolates smoothly across fractional frames', () => {
    const project = makeCycleCardProject();
    const beat = project.beats[0] as CardBeat;
    const schedule = resolveCardCycleSchedule(beat, 24)!;

    expect(cardCycleWindows(beat, 24)).toEqual([
      { fromIndex: 0, toIndex: 1, from: 24, to: 32 },
      { fromIndex: 1, toIndex: 2, from: 44, to: 52 },
      { fromIndex: 2, toIndex: 3, from: 64, to: 72 },
      { fromIndex: 3, toIndex: 4, from: 84, to: 92 },
    ]);

    // Before first transition: holding 'plans'
    const before = evaluateCardCycle(schedule, 12);
    expect(before).toMatchObject({
      transitioning: false,
      fromIndex: 0,
      toIndex: 0,
      fromWord: 'plans',
      toWord: 'plans',
      outYPct: 0,
      outOpacity: 1,
    });

    // Mid-transition (exact midpoint of [24, 32], easeInOutCubic(0.5) = 0.5)
    const mid = evaluateCardCycle(schedule, 28);
    expect(mid.transitioning).toBe(true);
    expect(mid.fromWord).toBe('plans');
    expect(mid.toWord).toBe('ideas');
    expect(mid.t).toBeCloseTo(0.5, 6);
    expect(mid.outYPct).toBeCloseTo(-CARD_CYCLE_TRAVEL_PCT / 2, 6);
    expect(mid.outOpacity).toBeCloseTo(0.5, 6);
    expect(mid.inYPct).toBeCloseTo(CARD_CYCLE_TRAVEL_PCT / 2, 6);
    expect(mid.inOpacity).toBeCloseTo(0.5, 6);

    // Fractional sub-frames inside [24, 32] advance monotonically for 180° motion blur
    const subA = evaluateCardCycle(schedule, 27.85);
    const subB = evaluateCardCycle(schedule, 28.0);
    const subC = evaluateCardCycle(schedule, 28.15);
    expect(subA.outYPct).toBeGreaterThan(subB.outYPct);
    expect(subB.outYPct).toBeGreaterThan(subC.outYPct);
    expect(subA.inYPct).toBeGreaterThan(subB.inYPct);
    expect(subB.inYPct).toBeGreaterThan(subC.inYPct);
    expect(subA.outOpacity).toBeGreaterThan(subB.outOpacity);
    expect(subB.outOpacity).toBeGreaterThan(subC.outOpacity);
    expect(subA.inOpacity).toBeLessThan(subB.inOpacity);
    expect(subB.inOpacity).toBeLessThan(subC.inOpacity);

    // Hold between transitions: settled on 'ideas', then 'recipes', then 'goals', then 'links'
    expect(evaluateCardCycle(schedule, 32)).toMatchObject({ transitioning: false, fromWord: 'ideas' });
    expect(evaluateCardCycle(schedule, 56)).toMatchObject({ transitioning: false, fromWord: 'recipes' });
    expect(evaluateCardCycle(schedule, 76)).toMatchObject({ transitioning: false, fromWord: 'goals' });
    expect(evaluateCardCycle(schedule, 92)).toMatchObject({ transitioning: false, fromWord: 'links' });
    expect(evaluateCardCycle(schedule, 119)).toMatchObject({ transitioning: false, fromWord: 'links' });
  });

  it('supports direction: down (outgoing +108%, incoming -108%) and zero-frame hard cuts', () => {
    const downProject = makeCycleCardProject({
      cycleWords: {
        words: ['plans', 'ideas'],
        startFrame: 10,
        holdFrames: 8,
        transitionFrames: 10,
        easing: 'linear',
        direction: 'down',
      },
    });
    const downSchedule = resolveCardCycleSchedule(downProject.beats[0] as CardBeat, 24)!;
    const midDown = evaluateCardCycle(downSchedule, 15);
    expect(midDown.transitioning).toBe(true);
    expect(midDown.outYPct).toBeCloseTo(54, 6);
    expect(midDown.inYPct).toBeCloseTo(-54, 6);
    expect(midDown.outOpacity).toBeCloseTo(0.5, 6);
    expect(midDown.inOpacity).toBeCloseTo(0.5, 6);

    const hardCutProject = makeCycleCardProject({
      cycleWords: {
        words: ['plans', 'ideas', 'recipes'],
        startFrame: 10,
        holdFrames: 12,
        transitionFrames: 0,
      },
    });
    const cutSchedule = resolveCardCycleSchedule(hardCutProject.beats[0] as CardBeat, 24)!;
    expect(evaluateCardCycle(cutSchedule, 9.9)).toMatchObject({ transitioning: false, fromWord: 'plans' });
    expect(evaluateCardCycle(cutSchedule, 10)).toMatchObject({ transitioning: false, fromWord: 'ideas' });
    expect(evaluateCardCycle(cutSchedule, 22)).toMatchObject({ transitioning: false, fromWord: 'recipes' });
  });
});

describe('CardBeat {{cycle}} DOM rendering', () => {
  it('keeps segmented rendering active throughout the beat, renders outgoing & incoming words with smooth width interpolation, and holds final word', () => {
    const project = makeCycleCardProject({
      cycleWords: {
        words: STORYBOARD_WORDS,
        startFrame: 24,
        holdFrames: 12,
        transitionFrames: 8,
        easing: 'linear',
        direction: 'up',
        color: '#5D34B8',
      },
    });

    // After initial reveal (frame 20): segmented slot stays mounted holding 'plans' with accent color
    const doc20 = parseSlotHtml(renderSequence(project, 20, { format: '16x9' }));
    const slot20 = doc20.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    expect(slot20).not.toBeNull();
    expect(slot20.getAttribute('data-muse-card-cycle-state')).toBe('holding');
    expect(slot20.getAttribute('data-muse-card-cycle-index')).toBe('0');
    expect(slot20.style.display).toBe('inline-block');
    expect(slot20.style.color).toBe('rgb(93, 52, 184)');
    expect(slot20.querySelector('[data-muse-card-cycle-word="active"]')?.textContent).toBe('plans');
    expect(doc20.querySelector('[data-muse-card-text="cycle-card"]')?.textContent).not.toContain('{{cycle}}');

    // Mid-transition from 'ideas' (index 1) -> 'recipes' (index 2) at frame 48 (linear t = 0.5)
    // Also verify fractional sub-frame 48.25 moves further along both Y, opacity, and width!
    const doc44 = parseSlotHtml(renderSequence(project, 44, { format: '16x9' }));
    const doc48 = parseSlotHtml(renderSequence(project, 48, { format: '16x9' }));
    const doc48Sub = parseSlotHtml(renderSequence(project, 48.25, { format: '16x9' }));
    const doc52 = parseSlotHtml(renderSequence(project, 52, { format: '16x9' }));

    const wIdeas = parseFloat(doc44.querySelector<HTMLElement>('[data-muse-card-cycle]')!.style.width);
    const wMid = parseFloat(doc48.querySelector<HTMLElement>('[data-muse-card-cycle]')!.style.width);
    const wSub = parseFloat(doc48Sub.querySelector<HTMLElement>('[data-muse-card-cycle]')!.style.width);
    const wRecipes = parseFloat(doc52.querySelector<HTMLElement>('[data-muse-card-cycle]')!.style.width);

    expect(wRecipes).toBeGreaterThan(wIdeas);
    expect(wMid).toBeCloseTo((wIdeas + wRecipes) / 2, 1);
    expect(wSub).toBeGreaterThan(wMid);
    expect(wSub).toBeLessThan(wRecipes);

    const slot48 = doc48.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    expect(slot48.getAttribute('data-muse-card-cycle-state')).toBe('transitioning');
    expect(slot48.getAttribute('data-muse-card-cycle-index')).toBe('1->2');

    const outgoing = slot48.querySelector<HTMLElement>('[data-muse-card-cycle-word="outgoing"]')!;
    const incoming = slot48.querySelector<HTMLElement>('[data-muse-card-cycle-word="incoming"]')!;
    expect(outgoing.textContent).toBe('ideas');
    expect(incoming.textContent).toBe('recipes');
    expect(outgoing.style.transform).toBe('translateY(-54%)');
    expect(outgoing.style.opacity).toBe('0.5');
    expect(incoming.style.transform).toBe('translateY(54%)');
    expect(incoming.style.opacity).toBe('0.5');

    // Fractional frame 48.25 (t = 4.25/8 = 0.53125 -> outY = -57.375 -> -57.37%, inY = 50.625 -> 50.63%)
    const slotSub = doc48Sub.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    const outSub = slotSub.querySelector<HTMLElement>('[data-muse-card-cycle-word="outgoing"]')!;
    const inSub = slotSub.querySelector<HTMLElement>('[data-muse-card-cycle-word="incoming"]')!;
    expect(outSub.style.transform).toBe('translateY(-57.37%)');
    expect(inSub.style.transform).toBe('translateY(50.63%)');

    // Final settled frame (frame 100): holding 'links'
    const doc100 = parseSlotHtml(renderSequence(project, 100, { format: '16x9' }));
    const slot100 = doc100.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    expect(slot100.getAttribute('data-muse-card-cycle-state')).toBe('holding');
    expect(slot100.querySelector('[data-muse-card-cycle-word="active"]')?.textContent).toBe('links');

    // Also verify width estimator keeps proportional ordering for all 5 storyboard words
    const est = Object.fromEntries(STORYBOARD_WORDS.map((w) => [w, estimateCycleWordWidthPx(w, 88)]));
    expect(est.recipes).toBeGreaterThan(est.plans);
    expect(est.plans).toBeGreaterThan(est.links);
  });

  it('composes cleanly with inline {{plate}} / {{plate2}} tokens and preserves spaces around {{cycle}}', () => {
    const project = makeCycleCardProject({
      text: 'Bring your people {{plate}} and {{cycle}} together, with Muse Network {{plate2}}.',
      plate: 'closing-clip',
      plateStyle: 'inline',
      secondaryPlate: 'muses-clip',
      reveal: 'none',
    });

    const html = renderSequence(project, 20, { format: '16x9' });
    const doc = parseSlotHtml(html);
    expect(doc.querySelector('[data-muse-card-plate-slot="primary"]')).not.toBeNull();
    expect(doc.querySelector('[data-muse-card-plate-slot="secondary"]')).not.toBeNull();
    expect(doc.querySelector('[data-muse-card-cycle="cycle-card"]')).not.toBeNull();

    const pText = (doc.querySelector('[data-muse-card-text="cycle-card"]')?.textContent ?? '').replace(/\u200B/g, '');
    expect(pText).toContain('and plans together,');
    expect(pText).not.toContain('{{plate}}');
    expect(pText).not.toContain('{{plate2}}');
    expect(pText).not.toContain('{{cycle}}');
  });

  it('integrates with reveal: words at frame 0..fadeInFrames without clipping mask and keeps swap clip-path active during cycling', () => {
    const wordsReveal = makeCycleCardProject({ reveal: 'words', fadeInFrames: 16 });
    const doc0 = parseSlotHtml(renderSequence(wordsReveal, 0, { format: '16x9' }));
    const slot0 = doc0.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    expect(slot0).not.toBeNull();
    // At frame 0 in 16x9 (scale = sqrt(1920/1080) -> risePx = Math.round(22 * scale) = 29):
    // outer slot stays unclipped (overflow: visible, no clip-path) while inner reveal wrapper sits at +29px & opacity 0
    expect(slot0.style.overflow).toBe('visible');
    expect(slot0.innerHTML).not.toContain('clip-path');
    expect(slot0.outerHTML).not.toContain('clip-path');
    expect(slot0.innerHTML).toContain('translateY(29px)');
    expect(slot0.innerHTML).toContain('opacity:0');

    // During an active {{cycle}} swap, the swap wrapper retains its vertical clip-path
    const fadeReveal = makeCycleCardProject({ reveal: 'fade', fadeInFrames: 16 });
    const docFade = parseSlotHtml(renderSequence(fadeReveal, 48, { format: '16x9' }));
    const slotFade = docFade.querySelector<HTMLElement>('[data-muse-card-cycle="cycle-card"]')!;
    expect(slotFade).not.toBeNull();
    expect(slotFade.getAttribute('data-muse-card-cycle-state')).toBe('transitioning');
    expect(slotFade.innerHTML).toContain('clip-path:inset(0 -9999px 0 -9999px)');
    expect(slotFade.querySelector('[data-muse-card-cycle-word="outgoing"]')?.textContent).toBe('ideas');
    expect(slotFade.querySelector('[data-muse-card-cycle-word="incoming"]')?.textContent).toBe('recipes');
  });

  it('strips raw {{cycle}} cleanly when cycleWords is omitted', () => {
    expect(stripCycleToken('All your {{cycle}} in one place.')).toBe('All your in one place.');
    expect(stripCycleToken('All your {{cycle}}, together.')).toBe('All your, together.');

    const project = makeCycleCardProject({
      text: 'All your {{cycle}}, together.',
      cycleWords: undefined,
      reveal: 'none',
    });
    const html = renderSequence(project, 20, { format: '16x9' });
    expect(html).not.toContain('{{cycle}}');
    expect(html).not.toContain('data-muse-card-cycle');
    expect(html).toContain('All your, together.');
  });
});

describe('CardBeat.cycleWords motion blur & validation integration', () => {
  it('emits card cycle motion-blur spans for every kinetic transition window on background/combined layers', () => {
    const project = makeCycleCardProject({
      fadeInFrames: 12,
      cycleWords: {
        words: STORYBOARD_WORDS,
        startFrame: 24,
        holdFrames: 12,
        transitionFrames: 8,
      },
    });
    const timeline = buildTimeline(project);

    const combinedSpans = motionSpans(project, timeline, 'combined', 'en-US');
    expect(combinedSpans).toEqual([
      { beatId: 'cycle-card', reason: 'card fade-in', from: 0, to: 12 },
      { beatId: 'cycle-card', reason: 'card cycle', from: 24, to: 32 },
      { beatId: 'cycle-card', reason: 'card cycle', from: 44, to: 52 },
      { beatId: 'cycle-card', reason: 'card cycle', from: 64, to: 72 },
      { beatId: 'cycle-card', reason: 'card cycle', from: 84, to: 92 },
    ]);

    // Phone and bubbles layers do not draw card text, so no card cycle spans leak there
    expect(motionSpans(project, timeline, 'phone', 'en-US')).toEqual([]);
    expect(motionSpans(project, timeline, 'bubbles', 'en-US')).toEqual([]);

    // Mid-transition frames are marked moving; mid-hold frames stay crisp (single capture)
    const allFrames = Array.from({ length: timeline.durationFrames }, (_, i) => i);
    const moving = movingFrames(timeline, combinedSpans, allFrames, DEFAULT_MOTION_BLUR);
    expect(moving.has(28)).toBe(true);
    expect(moving.has(38)).toBe(false);
    expect(moving.has(48)).toBe(true);
    expect(moving.has(58)).toBe(false);
    expect(moving.has(88)).toBe(true);
    expect(moving.has(105)).toBe(false);

    // Hard-cut cycleWords (transitionFrames: 0) emits zero card cycle blur spans
    const hardCut = makeCycleCardProject({
      fadeInFrames: 0,
      reveal: 'none',
      cycleWords: { words: STORYBOARD_WORDS, startFrame: 24, holdFrames: 12, transitionFrames: 0 },
    });
    expect(motionSpans(hardCut, buildTimeline(hardCut), 'combined', 'en-US')).toEqual([]);
  });

  it('strips {{cycle}} cleanly in validate() when calculating card reading speed', () => {
    // 55 visible frames is enough for "All your, together." (~19 chars -> ~46 f)
    // but would fail if raw "{{cycle}}" (9 extra chars) were counted in reading speed.
    const enoughWhenStripped = makeCycleCardProject({
      durationFrames: 55,
      fadeInFrames: 0,
      text: 'All your {{cycle}}, together.',
    });
    expect(
      validate({ project: enoughWhenStripped, format: '16x9', locale: 'en-US' }).filter(
        (w) => w.code === 'line-too-brief',
      ),
    ).toEqual([]);

    // When genuinely too brief, the warning snippet never leaks raw "{{cycle}}"
    const tooBrief = makeCycleCardProject({
      durationFrames: 20,
      fadeInFrames: 0,
      text: 'All your {{cycle}}, together in one shared space.',
    });
    const warnings = validate({ project: tooBrief, format: '16x9', locale: 'en-US' }).filter(
      (w) => w.code === 'line-too-brief',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).not.toContain('{{cycle}}');
    expect(warnings[0]!.message).toContain('All your, together');
  });
});
