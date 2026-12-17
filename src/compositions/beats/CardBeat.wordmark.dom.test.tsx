import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, safeParseProject, type CardBeat, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { validate } from '../../engine/validate';
import { Sequence } from '../Sequence';
import { CARD_BASE_FONT_PX, CARD_CAP_HEIGHT_EM, cardWordmarkMetrics, stripWordmarkToken } from './CardBeat';

const WORDMARK_W = 213.729;
const WORDMARK_H = 76;

function makeWordmarkProject(cardOverrides: Partial<CardBeat> = {}): Project {
  const base = createEmptyProject('wordmark-card');
  const card: CardBeat = {
    id: 'intro-title',
    type: 'card',
    durationFrames: 64,
    text: 'Introducing\n{{wordmark}} shared spaces',
    background: '#FFFFFF',
    color: '#111112',
    fadeInFrames: 14,
    fontScale: 0.9,
    reveal: 'staccato',
    wordmark: { asset: 'brand-muse-wordmark', capTop: 0, baseline: 0.985 },
    ...cardOverrides,
  };
  return parseProject({
    ...base,
    formats: ['16x9'],
    assets: [
      {
        id: 'brand-muse-wordmark',
        kind: 'image',
        path: 'assets/brand/muse-wordmark.svg',
        width: WORDMARK_W,
        height: WORDMARK_H,
        source: { type: 'file' },
      },
    ],
    beats: [card],
  });
}

function renderDoc(project: Project, frame: number): Document {
  const ctx: FrameContextValue = {
    project,
    timeline: buildTimeline(project),
    frame,
    fps: project.fps,
    format: FORMATS['16x9'],
    locale: project.defaultLocale,
    mode: 'render',
    playing: false,
    layers: layerVisibility('combined'),
    assetUrl: (path) => '/' + encodeURI(path),
    frameSources: {},
    showPlaceholderLabels: false,
  };
  const html = renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <Sequence />
    </FrameContext.Provider>,
  );
  return new DOMParser().parseFromString(html, 'text/html');
}

const wordmarkSlot = (doc: Document) => doc.querySelector<HTMLElement>('[data-muse-card-wordmark="intro-title"]');
const headlineText = (doc: Document) => doc.querySelector('[data-muse-card-text="intro-title"]')?.textContent ?? '';

describe('CardBeat inline {{wordmark}} token', () => {
  it('parses the wordmark config and rejects a baseline at or above capTop', () => {
    expect(makeWordmarkProject().beats[0]).toMatchObject({ wordmark: { asset: 'brand-muse-wordmark', baseline: 0.985 } });
    const base = makeWordmarkProject();
    const bad = { ...base, beats: [{ ...base.beats[0], wordmark: { asset: 'brand-muse-wordmark', capTop: 0.6, baseline: 0.5 } }] };
    expect(safeParseProject(bad).ok).toBe(false);
  });

  it('sizes the wordmark so its cap height matches the headline cap height and hangs the sub-baseline part', () => {
    const project = makeWordmarkProject();
    const asset = project.assets[0]!;
    const fontSize = 100;
    const m = cardWordmarkMetrics({ asset: asset.id, capTop: 0.1, baseline: 0.9 }, asset, fontSize);
    expect(m.height * 0.8).toBeCloseTo(fontSize * CARD_CAP_HEIGHT_EM, 1);
    expect(m.width / m.height).toBeCloseTo(WORDMARK_W / WORDMARK_H, 2);
    expect(m.descent).toBeCloseTo(m.height * 0.1, 1);
  });

  it('reveals the wordmark as one staccato word in sequence with a stable box from frame 0 through the hold', () => {
    const project = makeWordmarkProject();
    const card = project.beats[0] as CardBeat;
    const fontSize = Math.round(CARD_BASE_FONT_PX * 0.9 * Math.sqrt(1920 / 1080));
    const expected = cardWordmarkMetrics(card.wordmark!, project.assets[0]!, fontSize);

    const boxes = [0, 2, 4, 30, 63].map((frame) => {
      const doc = renderDoc(project, frame);
      const slot = wordmarkSlot(doc);
      expect(slot, `frame ${frame}`).not.toBeNull();
      expect(headlineText(doc)).not.toContain('{{wordmark}}');
      return { frame, doc, slot: slot! };
    });
    for (const { slot } of boxes) {
      expect(slot.style.width).toBe(`${expected.width}px`);
      expect(slot.style.height).toBe(`${expected.height}px`);
      expect(slot.style.marginBottom).toBe(`-${expected.descent}px`);
      expect(slot.style.verticalAlign).toBe('baseline');
      expect(slot.querySelector('img')?.getAttribute('src')).toBe('/assets/brand/muse-wordmark.svg');
    }

    // Staccato order: "Introducing" (word 0) → wordmark (word 1) → "shared" (word 2) → "spaces" (word 3).
    const [f0, f2] = boxes;
    expect(f0!.slot.style.opacity).toBe('0');
    expect(f2!.slot.style.opacity).toBe('1');
    const words2 = [...f2!.doc.querySelectorAll<HTMLElement>('[data-muse-card-word]')].map((w) => [w.textContent, w.style.opacity]);
    expect(words2).toEqual([
      ['Introducing', '1'],
      ['shared', '0'],
      ['spaces', '0'],
    ]);

    const hold = boxes[3]!;
    expect(hold.slot.style.opacity).toBe('1');
    expect(hold.slot.style.transform).toBe('');
    expect(headlineText(hold.doc)).toBe('Introducing shared spaces');
  });

  it('scales the wordmark from its baseline and nudges it visually by offsetY without reflowing the reveal', () => {
    const asset = makeWordmarkProject().assets[0]!;
    const fontSize = 100;
    const base = cardWordmarkMetrics({ asset: asset.id, capTop: 0.1, baseline: 0.9 }, asset, fontSize);
    const big = cardWordmarkMetrics({ asset: asset.id, capTop: 0.1, baseline: 0.9, scale: 1.12 }, asset, fontSize);
    expect(big.height).toBeCloseTo(base.height * 1.12, 1);
    expect(big.width).toBeCloseTo(base.width * 1.12, 1);
    // Baseline anchor: the hung sub-baseline part scales with the box, so the wordmark baseline stays on the text baseline.
    expect(big.descent).toBeCloseTo(base.descent * 1.12, 1);
    expect(big.offsetY).toBe(0);
    expect(cardWordmarkMetrics({ asset: asset.id, offsetY: -0.04 }, asset, fontSize).offsetY).toBe(-4);

    const project = makeWordmarkProject({
      wordmark: { asset: 'brand-muse-wordmark', capTop: 0, baseline: 0.985, scale: 1.12, offsetY: 0.02 },
    });
    const card = project.beats[0] as CardBeat;
    const fontSize16x9 = Math.round(CARD_BASE_FONT_PX * 0.9 * Math.sqrt(1920 / 1080));
    const expected = cardWordmarkMetrics(card.wordmark!, project.assets[0]!, fontSize16x9);
    expect(expected.offsetY).toBeGreaterThan(0);
    for (const frame of [0, 2, 30, 63]) {
      const slot = wordmarkSlot(renderDoc(project, frame))!;
      expect(slot.style.width, `frame ${frame}`).toBe(`${expected.width}px`);
      expect(slot.style.height).toBe(`${expected.height}px`);
      expect(slot.style.marginBottom).toBe(`-${expected.descent}px`);
    }
    expect(wordmarkSlot(renderDoc(project, 30))!.style.transform).toBe(`translateY(${expected.offsetY}px)`);

    const base0 = makeWordmarkProject();
    const outOfRange = (wordmark: object) => ({ ...base0, beats: [{ ...base0.beats[0], wordmark: { asset: 'brand-muse-wordmark', ...wordmark } }] });
    expect(safeParseProject(outOfRange({ scale: 2.5 })).ok).toBe(false);
    expect(safeParseProject(outOfRange({ offsetY: 0.6 })).ok).toBe(false);
  });

  it('strips the token cleanly when the card has no drawable wordmark asset', () => {
    expect(stripWordmarkToken('Introducing\n{{wordmark}} shared spaces')).toBe('Introducing\nshared spaces');
    expect(stripWordmarkToken('Meet {{wordmark}} today')).toBe('Meet today');
    expect(stripWordmarkToken('Say hi to {{wordmark}}.')).toBe('Say hi to.');

    const project = makeWordmarkProject({ wordmark: undefined });
    const doc = renderDoc(project, 40);
    expect(wordmarkSlot(doc)).toBeNull();
    expect(headlineText(doc)).toBe('Introducing\nshared spaces');
  });

  it('reports a missing wordmark asset and ignores the token when timing card reads', () => {
    const missing = makeWordmarkProject({ wordmark: { asset: 'nope' } });
    const warnings = validate({ project: missing, format: '16x9', locale: 'en-US' });
    expect(warnings.some((w) => w.code === 'missing-asset' && w.message.includes('inline wordmark'))).toBe(true);
    expect(warnings.some((w) => w.message.includes('{{wordmark}}'))).toBe(false);
  });
});
