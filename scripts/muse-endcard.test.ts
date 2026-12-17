import { describe, expect, it } from 'vitest';
import { CARD_BASE_FONT_PX, cardWordmarkMetrics } from '../src/compositions/beats/CardBeat';
import { createEmptyProject } from '../src/engine/defaults';
import { parseProject, type CardBeat } from '../src/engine/schema';
import { isWordmarkRevealCard } from '../src/engine/timeline';
import { MUSE_ENDCARD_BEAT_ID, applyMuseEndCard, museEndCardAssets, museEndCardBeat, type WriteOnMeta } from './muse-endcard';

const META: WriteOnMeta = {
  fps: 24,
  frames: 19,
  coverSize: { width: 1170, height: 416 },
  slide: Array.from({ length: 19 }, (_, i) => 0.13 * (1 - i / 19) ** 2),
};

function rawProject() {
  const base = createEmptyProject('muse-endcard-test');
  return {
    ...base,
    revision: 7,
    beats: [
      {
        id: 'end-card',
        type: 'card',
        durationFrames: 90,
        text: 'Bring your people and plans together with Muse Network.',
        background: '#FFFFFF',
        color: '#111112',
        inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 10 },
        outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10 },
      },
      { id: 'disabled-tail', type: 'card', durationFrames: 30, enabled: false, text: 'x', background: '#FFFFFF', color: '#111112' },
    ],
  } as unknown as Parameters<typeof applyMuseEndCard>[0];
}

describe('Muse end card', () => {
  it('writes on, then holds 1 s', () => {
    expect(museEndCardBeat(META, 24).durationFrames).toBe(19 + 24);
    expect(museEndCardBeat({ ...META, fps: 30 }, 24).durationFrames).toBe(16 + 24);
  });

  it('draws the wordmark at its Figma size (584.943 × 208) in 16:9', () => {
    const beat = museEndCardBeat(META, 24);
    const fontSize = Math.round(CARD_BASE_FONT_PX * beat.fontScales!['16x9']! * Math.sqrt(1920 / 1080));
    const m = cardWordmarkMetrics(beat.wordmark!, museEndCardAssets(META)[0]!, fontSize);
    expect(Math.abs(m.height - 208)).toBeLessThan(0.05);
    expect(Math.abs(m.width - 584.943)).toBeLessThan(0.1);
  });

  it('appends the end card after a hard cut, bumps the revision, and re-applies idempotently', () => {
    const once = applyMuseEndCard(rawProject(), META, '2026-12-16T00:00:00.000Z');
    expect(once.revision).toBe(8);
    const endCard = once.beats.find((b) => b.id === 'end-card')!;
    expect(endCard.outTransition).toBeUndefined();
    expect(endCard.inTransition).toBeDefined();
    const last = once.beats[once.beats.length - 1]!;
    expect(last.id).toBe(MUSE_ENDCARD_BEAT_ID);
    expect(last.inTransition).toBeUndefined();
    const project = parseProject(once);
    expect(isWordmarkRevealCard(project.beats[project.beats.length - 1] as CardBeat)).toBe(true);

    const twice = applyMuseEndCard(once, { ...META, frames: 18 });
    expect(twice.revision).toBe(9);
    expect(twice.assets.filter((a) => a.id.startsWith('brand-muse-'))).toHaveLength(3);
    expect(twice.beats.map((b) => b.id)).toEqual(['end-card', 'disabled-tail', MUSE_ENDCARD_BEAT_ID]);
    expect(twice.beats[2]!.durationFrames).toBe(18 + 24);
  });
});
