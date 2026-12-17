import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, safeParseProject, type Asset, type CardBeat, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline, isWordmarkRevealCard } from '../../engine/timeline';
import { Sequence } from '../Sequence';
import { CARD_BASE_FONT_PX, CARD_CAP_HEIGHT_EM, cardWordmarkMetrics, staccatoRevealTiming } from './CardBeat';

const SVG_ASSET = {
  id: 'brand-muse-wordmark',
  kind: 'image',
  path: 'assets/brand/muse-wordmark.svg',
  width: 213.729,
  height: 76,
  source: { type: 'file' },
} as const;
const LOTTIE_ASSET = {
  id: 'brand-muse-wordmark-lottie',
  kind: 'lottie',
  path: 'assets/brand/wordmark.json',
  width: 1920,
  height: 1080,
  fps: 60,
  frameCount: 90,
  durationSec: 1.5,
  contentBox: { x: 640, y: 420, width: 640, height: 227.5 },
  source: { type: 'file' },
} as const;

function makeProject(wordmarkAsset: string): Project {
  const base = createEmptyProject('lottie-wordmark-card');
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
    wordmark: { asset: wordmarkAsset, capTop: 0, baseline: 0.985, scale: 1.12 },
  };
  return parseProject({ ...base, formats: ['16x9'], assets: [SVG_ASSET, LOTTIE_ASSET], beats: [card] });
}

function renderDoc(project: Project, frame: number, formatId: FormatId = '16x9'): Document {
  const ctx: FrameContextValue = {
    project,
    timeline: buildTimeline(project),
    frame,
    fps: project.fps,
    format: FORMATS[formatId],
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

const slotOf = (doc: Document) => doc.querySelector<HTMLElement>('[data-muse-card-wordmark="intro-title"]')!;
const lottieOf = (doc: Document) => doc.querySelector<HTMLElement>('[data-muse-lottie="brand-muse-wordmark-lottie"]');

describe('CardBeat Lottie {{wordmark}}', () => {
  it('lays out to the contentBox so the padded canvas overflows and the cap height/baseline match the SVG', () => {
    const project = makeProject('brand-muse-wordmark-lottie');
    const lottie = project.assets.find((a) => a.id === LOTTIE_ASSET.id)!;
    const svg = project.assets.find((a) => a.id === SVG_ASSET.id)!;
    const card = project.beats[0] as CardBeat;
    const fontSize = 100;
    const m = cardWordmarkMetrics(card.wordmark!, lottie, fontSize);
    const ref = cardWordmarkMetrics(card.wordmark!, svg, fontSize);
    expect(m.height * 0.985).toBeCloseTo(fontSize * CARD_CAP_HEIGHT_EM * 1.12, 1);
    expect(m.height).toBe(ref.height);
    expect(m.descent).toBe(ref.descent);
    expect(m.width / m.height).toBeCloseTo(640 / 227.5, 3);
    const k = m.height / 227.5;
    expect(m.media!.left).toBeCloseTo(-640 * k, 1);
    expect(m.media!.top).toBeCloseTo(-420 * k, 1);
    expect(m.media!.width).toBeCloseTo(1920 * k, 1);
    expect(m.media!.height).toBeCloseTo(1080 * k, 1);
    expect(ref.media).toBeUndefined();
  });

  it('starts the Lottie at its staccato slot instead of popping on, then holds the last frame', () => {
    const project = makeProject('brand-muse-wordmark-lottie');
    const { wordStagger } = staccatoRevealTiming(4, 14, 24);
    const start = 1 * wordStagger; // "Introducing" is word 0, the wordmark word 1
    const fontSize = Math.round(CARD_BASE_FONT_PX * 0.9 * Math.sqrt(1920 / 1080));
    const card = project.beats[0] as CardBeat;
    const expected = cardWordmarkMetrics(card.wordmark!, project.assets.find((a) => a.id === LOTTIE_ASSET.id)!, fontSize);

    const at = (frame: number) => {
      const doc = renderDoc(project, frame);
      const slot = slotOf(doc);
      const player = lottieOf(doc)!;
      return { doc, slot, player, lottieFrame: player.getAttribute('data-muse-lottie-frame') };
    };

    const f0 = at(0);
    expect(f0.lottieFrame).toBeNull();
    expect(f0.player.style.visibility).toBe('hidden');
    for (const frame of [0, 2, 8, 40, 63]) {
      const { slot, player } = at(frame);
      expect(slot.style.opacity, `frame ${frame}`).toBe('1');
      expect(slot.style.transform).toBe('');
      expect(slot.style.position).toBe('relative');
      expect(slot.style.width).toBe(`${expected.width}px`);
      expect(slot.style.height).toBe(`${expected.height}px`);
      expect(slot.style.marginBottom).toBe(`-${expected.descent}px`);
      expect(player.style.position).toBe('absolute');
      expect(player.style.left).toBe(`${expected.media!.left}px`);
      expect(player.style.top).toBe(`${expected.media!.top}px`);
      expect(player.style.width).toBe(`${expected.media!.width}px`);
    }
    expect(Number(at(2).lottieFrame)).toBeCloseTo((2 - start) * 2.5, 2);
    expect(Number(at(8).lottieFrame)).toBeCloseTo((8 - start) * 2.5, 2);
    expect(at(40).lottieFrame).toBe('89');
    expect(at(63).lottieFrame).toBe('89');

    // The rest of the line keeps its staccato pop: "shared" (word 2) is still hidden on frame 2.
    const words = [...at(2).doc.querySelectorAll<HTMLElement>('[data-muse-card-word]')].map((w) => [w.textContent, w.style.opacity]);
    expect(words).toEqual([
      ['Introducing', '1'],
      ['shared', '0'],
      ['spaces', '0'],
    ]);
  });

  it('keeps the static SVG wordmark markup unchanged', () => {
    const doc = renderDoc(makeProject('brand-muse-wordmark'), 0);
    const slot = slotOf(doc);
    expect(slot.style.opacity).toBe('0');
    expect(slot.style.position).toBe('');
    expect(lottieOf(doc)).toBeNull();
    const img = slot.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/assets/brand/muse-wordmark.svg');
    expect(img.style.width).toBe('100%');
  });

  it('plays a lone {{wordmark}} reveal card from frame 0 as a block centered on the frame, then holds the last frame', () => {
    const base = makeProject('brand-muse-wordmark-lottie');
    const reveal: CardBeat = {
      id: 'wordmark-reveal',
      type: 'card',
      durationFrames: 60,
      text: '{{wordmark}}',
      background: '#FFFFFF',
      color: '#111112',
      reveal: 'none',
      fontScales: { '16x9': 1.4, '9x16': 1.6 },
      wordmark: { asset: LOTTIE_ASSET.id, scale: 2 },
    };
    const project = parseProject({ ...base, formats: ['16x9', '9x16'], beats: [reveal] });
    expect(isWordmarkRevealCard(project.beats[0] as CardBeat)).toBe(true);
    expect(isWordmarkRevealCard(base.beats[0] as CardBeat)).toBe(false);

    for (const formatId of ['16x9', '9x16'] as const) {
      const format = FORMATS[formatId];
      const fontSize = Math.round(CARD_BASE_FONT_PX * reveal.fontScales![formatId]! * Math.sqrt(format.width / 1080));
      const m = cardWordmarkMetrics(reveal.wordmark!, project.assets.find((a) => a.id === LOTTIE_ASSET.id)!, fontSize);
      const doc = renderDoc(project, 0, formatId);
      const slot = doc.querySelector<HTMLElement>('[data-muse-card-wordmark="wordmark-reveal"]')!;
      expect(slot.style.display).toBe('block');
      expect(slot.style.marginBottom).toBe('');
      expect(slot.style.verticalAlign).toBe('');
      expect(slot.style.height).toBe(`${m.height}px`);
      const text = doc.querySelector<HTMLElement>('[data-muse-card-text="wordmark-reveal"]')!;
      expect([...text.childNodes]).toEqual([slot]);
      const content = doc.querySelector<HTMLElement>('[data-muse-card-content="wordmark-reveal"]')!;
      const left = parseFloat(content.style.left);
      const top = parseFloat(content.style.top);
      expect(left + parseFloat(content.style.width) / 2).toBe(format.width / 2);
      expect(top + parseFloat(content.style.height) / 2).toBe(format.height / 2);
      expect(content.style.justifyContent).toBe('center');
      expect(lottieOf(doc)!.getAttribute('data-muse-lottie-frame')).toBe('0');
    }

    const frameAt = (frame: number) => lottieOf(renderDoc(project, frame))!.getAttribute('data-muse-lottie-frame');
    expect(Number(frameAt(12))).toBeCloseTo(30, 3);
    expect(frameAt(35)).toBe('87.5');
    expect(frameAt(36)).toBe('89');
    expect(frameAt(59)).toBe('89');
  });

  it('writes an image wordmark on under per-frame covers while it slides to rest, then shows it uncovered', () => {
    const base = makeProject('brand-muse-wordmark');
    const cover = { id: 'writeon-cover', kind: 'image', path: 'assets/brand/cover.png', width: 428, height: 152 * 3, source: { type: 'file' } };
    const card: CardBeat = {
      id: 'muse-endcard',
      type: 'card',
      durationFrames: 40,
      text: '{{wordmark}}',
      background: '#000000',
      color: '#FFFFFF',
      reveal: 'none',
      wordmark: { asset: SVG_ASSET.id, writeOn: { cover: cover.id, frames: 3, fps: 12, slide: [0.1, 0.05, 0.02] } },
    };
    const project = parseProject({ ...base, assets: [...base.assets, cover], beats: [card] });
    const at = (frame: number) => {
      const slot = renderDoc(project, frame).querySelector<HTMLElement>('[data-muse-card-wordmark="muse-endcard"]')!;
      const coverEl = slot.querySelector<HTMLElement>('[data-muse-card-wordmark-cover]');
      return { slot, coverEl, img: coverEl?.querySelector<HTMLImageElement>('img') ?? null };
    };
    const width = parseFloat(at(0).slot.style.width);

    const f0 = at(0);
    expect(f0.coverEl!.getAttribute('data-muse-card-wordmark-cover')).toBe('0');
    expect(f0.img!.getAttribute('src')).toBe('/assets/brand/cover.png');
    expect(f0.img!.style.top).toBe('0%');
    expect(f0.img!.style.height).toBe('300%');
    expect(f0.slot.style.position).toBe('relative');
    expect(f0.slot.style.transform).toBe(`translateX(${Math.round(0.1 * width * 100) / 100}px)`);

    // 12 fps covers on the 24 fps timeline: cover 1 on frames 2-3, cover 2 on frames 4-5.
    expect(at(3).img!.style.top).toBe('-100%');
    expect(at(4).img!.style.top).toBe('-200%');
    expect(at(5).slot.style.transform).toBe(`translateX(${Math.round(0.02 * width * 100) / 100}px)`);
    const done = at(6);
    expect(done.coverEl).toBeNull();
    expect(done.slot.style.transform).toBe('');
  });

  it('keeps a wordmark that shares its line inline-block', () => {
    const doc = renderDoc(makeProject('brand-muse-wordmark-lottie'), 8);
    expect(slotOf(doc).style.display).toBe('inline-block');
    expect(slotOf(doc).style.verticalAlign).toBe('baseline');
  });

  it('accepts lottie assets with a positive contentBox only', () => {
    const base = makeProject('brand-muse-wordmark-lottie');
    const withBox = (contentBox: Asset['contentBox']) => ({
      ...base,
      assets: base.assets.map((a) => (a.id === LOTTIE_ASSET.id ? { ...a, contentBox } : a)),
    });
    expect(safeParseProject(withBox({ x: 0, y: 0, width: 10, height: 0 })).ok).toBe(false);
    expect(safeParseProject(withBox(undefined)).ok).toBe(true);
  });
});
