import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../src/engine/defaults';
import { getFormat } from '../../src/engine/formats';
import type { Asset, CardBeat, Project } from '../../src/engine/schema';
import { planFrameSources } from './frames';

const videoAsset = (id: string, extra: Partial<Asset> = {}): Asset => ({
  id,
  kind: 'video',
  path: `assets/plates/${id}.mov`,
  width: 3852,
  height: 2152,
  fps: 24,
  durationSec: 6,
  frameCount: 144,
  source: { type: 'file' },
  ...extra,
});

function cardProject(card: Partial<CardBeat> = {}, assets: Asset[] = [videoAsset('closing-video')]): Project {
  const base = createEmptyProject('Card plate extraction test');
  return {
    ...base,
    assets,
    beats: [
      {
        id: 'end-card',
        type: 'card',
        durationFrames: 72,
        text: 'Get more done together, with Muse.',
        background: '#FFFFFF',
        color: '#111112',
        plate: 'closing-video',
        plateTrimInFrame: 24,
        ...card,
      },
    ],
  };
}

describe('planFrameSources for CardBeat.plate', () => {
  it('plans video frame extraction honoring plateTrimInFrame on the combined layer', () => {
    const p = cardProject({ durationFrames: 4, plateTrimInFrame: 24 });
    const needs = planFrameSources(p, {
      formats: [getFormat('9x16'), getFormat('16x9')],
      layers: ['combined'],
    });
    expect(needs).toHaveLength(1);
    expect(needs[0]).toMatchObject({
      assetId: 'closing-video',
      usages: ['plate'],
      ext: 'jpg',
      frames: [24, 25, 26, 27],
    });
    // 16x9 cover fills 1920px wide, capped at MAX_FRAME_WIDTH (1920)
    expect(needs[0]?.width).toBe(1920);
  });

  it('defaults plateTrimInFrame to 0 and respects explicit frames and frameRange', () => {
    const p = cardProject({ durationFrames: 72, plateTrimInFrame: undefined });
    const needs = planFrameSources(p, {
      formats: [getFormat('9x16')],
      frames: [0, 12, 36],
      layers: ['combined'],
    });
    expect(needs[0]?.frames).toEqual([0, 12, 36]);
  });

  it('skips card video extraction on overlay-only layers (phone, bubbles)', () => {
    const p = cardProject({ durationFrames: 12, plateTrimInFrame: 24 });
    expect(planFrameSources(p, { formats: [getFormat('9x16')], layers: ['phone'] })).toEqual([]);
    expect(planFrameSources(p, { formats: [getFormat('9x16')], layers: ['bubbles'] })).toEqual([]);
  });

  it('ignores non-video (image) card plates', () => {
    const img: Asset = { id: 'closing-still', kind: 'image', path: 'assets/images/still.png', width: 1920, height: 1080, source: { type: 'file' } };
    const p = cardProject({ plate: 'closing-still', plateTrimInFrame: undefined }, [img]);
    expect(planFrameSources(p, { formats: [getFormat('9x16')], layers: ['combined'] })).toEqual([]);
  });

  it('sizes extraction width from custom CardBeat.plateLayout', () => {
    const p = cardProject(
      {
        durationFrames: 3,
        plateTrimInFrame: 10,
        plateLayout: { '9x16': { mode: 'contain', scale: 1, offsetX: 0, offsetY: 200 } },
      },
      [videoAsset('closing-video', { width: 1920, height: 1080 })],
    );
    p.formats = ['9x16'];
    const needs = planFrameSources(p, { formats: [getFormat('9x16')], layers: ['combined'] });
    expect(needs[0]?.frames).toEqual([10, 11, 12]);
    // 1080 rounded up to WIDTH_STEP (128) = 1152
    expect(needs[0]?.width).toBe(1152);
  });

  it('skips extracting inline plate and secondaryPlate video frames when showInlinePlates is false', () => {
    const assets = [videoAsset('closing-video'), videoAsset('muses-video')];
    const hidden = cardProject(
      {
        durationFrames: 4,
        plateStyle: 'inline',
        showInlinePlates: false,
        secondaryPlate: 'muses-video',
        secondaryPlateTrimInFrame: 6,
      },
      assets,
    );
    expect(planFrameSources(hidden, { formats: [getFormat('16x9')], layers: ['combined'] })).toEqual([]);

    const visible = cardProject(
      {
        durationFrames: 4,
        plateStyle: 'inline',
        showInlinePlates: true,
        secondaryPlate: 'muses-video',
        secondaryPlateTrimInFrame: 6,
      },
      assets,
    );
    const needs = planFrameSources(visible, { formats: [getFormat('16x9')], layers: ['combined'] });
    expect(needs.map((n) => n.assetId)).toEqual(['closing-video', 'muses-video']);
  });
});
