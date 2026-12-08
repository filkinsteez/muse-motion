import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../src/engine/defaults';
import { renderPageUrl } from './browser';
import { resolveJobSpec, reviewAppliesTo, reviewOutputName, type RenderJobRequest } from './plan';

const project = { ...createEmptyProject('Review test'), id: 'review-test' };

const spec = (overrides: Partial<RenderJobRequest> = {}): RenderJobRequest => ({
  projectPath: 'projects/x.muse.json',
  formats: ['9x16'],
  layers: ['combined'],
  locales: ['en-US'],
  outputs: { pngSequence: true, prores: true, mp4: true },
  ...overrides,
});

describe('review overlays in job specs', () => {
  it('defaults to none and dedupes', () => {
    expect(resolveJobSpec(spec(), project).reviewOverlays).toEqual([]);
    expect(resolveJobSpec(spec({ reviewOverlays: ['reels', 'tiktok', 'reels'] }), project).reviewOverlays).toEqual(['reels', 'tiktok']);
  });

  it('rejects unknown platforms and jobs without the combined 9x16 output', () => {
    expect(() => resolveJobSpec(spec({ reviewOverlays: ['snap' as never] }), project)).toThrow(/Unknown review overlay snap/);
    expect(() => resolveJobSpec(spec({ formats: ['16x9'], reviewOverlays: ['reels'] }), project)).toThrow(/only apply to the combined 9x16 output/);
    expect(() => resolveJobSpec(spec({ layers: ['phone', 'bubbles'], reviewOverlays: ['tiktok'] }), project)).toThrow(/include format 9x16 and layer combined/);
    expect(resolveJobSpec(spec({ formats: ['16x9', '9x16'], layers: ['phone', 'combined'], reviewOverlays: ['shorts'] }), project).reviewOverlays).toEqual([
      'shorts',
    ]);
  });

  it('names review copies next to the output they copy', () => {
    expect(reviewOutputName('parents-school-pickup_combined_9x16_24fps_en-US', 'reels')).toBe('parents-school-pickup_combined_9x16_24fps_en-US_REVIEW-reels');
    expect(reviewAppliesTo('combined', '9x16')).toBe(true);
    expect(reviewAppliesTo('combined', '16x9')).toBe(false);
    expect(reviewAppliesTo('phone', '9x16')).toBe(false);
  });

  it('passes the platform to the render page only when asked', () => {
    const base = { project: '/projects/x.muse.json', format: '9x16', layer: 'combined', locale: 'en-US' } as const;
    expect(new URL(renderPageUrl('http://127.0.0.1:5209', base)).searchParams.has('reviewOverlay')).toBe(false);
    expect(new URL(renderPageUrl('http://127.0.0.1:5209', { ...base, reviewOverlay: 'tiktok' })).searchParams.get('reviewOverlay')).toBe('tiktok');
  });
});
