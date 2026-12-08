import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import { intersects } from '../../engine/geometry';
import type { Rect } from '../../engine/schema';
import { PLATFORM_LAYOUTS, REELS_NAV_HEIGHT } from './layouts';
import {
  PLATFORM_CANVAS,
  PLATFORM_IDS,
  PLATFORM_SAFE_ZONES,
  parsePlatformList,
  platformSafeZone,
  platformUi,
  platformUiHits,
  safeZoneRect,
  unionSafeZone,
} from './platforms';

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + 2 * by, height: r.height + 2 * by });
const inside = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const canvas: Rect = { x: 0, y: 0, ...PLATFORM_CANVAS };

describe('platform layouts', () => {
  it('covers every platform and matches the 9x16 format canvas', () => {
    expect(Object.keys(PLATFORM_SAFE_ZONES).sort()).toEqual([...PLATFORM_IDS].sort());
    expect(Object.keys(PLATFORM_LAYOUTS).sort()).toEqual([...PLATFORM_IDS].sort());
    expect(PLATFORM_CANVAS).toEqual({ width: FORMATS['9x16'].width, height: FORMATS['9x16'].height });
  });

  it.each(PLATFORM_IDS)('%s: every UI group sits on the canvas and the column clears the caption block', (id) => {
    for (const nav of [false, true]) {
      const ui = platformUi(id, { bottomNav: nav });
      for (const box of Object.values(ui)) expect(inside(canvas, box)).toBe(true);
      expect(intersects(ui.actionColumn, ui.bottomInfo)).toBe(false);
      expect(intersects(ui.topBar, ui.actionColumn)).toBe(false);
    }
  });

  it('lifts the Reels bottom UI by the tab bar height only when the nav is shown', () => {
    const plain = platformUi('reels');
    const nav = platformUi('reels', { bottomNav: true });
    expect(plain.bottomNav).toBeUndefined();
    expect(nav.bottomNav).toEqual({ x: 0, y: 1920 - REELS_NAV_HEIGHT, width: 1080, height: REELS_NAV_HEIGHT });
    expect(nav.bottomInfo.y).toBe(plain.bottomInfo.y - REELS_NAV_HEIGHT);
    expect(nav.topBar).toEqual(plain.topBar);
    expect(platformUi('tiktok', { bottomNav: true })).toEqual(platformUi('tiktok'));
  });

  it('always includes TikTok’s tab bar, with the caption block and column above it', () => {
    const ui = platformUi('tiktok');
    expect(ui.bottomNav).toEqual({ x: 0, y: 1784, width: 1080, height: 136 });
    for (const box of [ui.actionColumn, ui.bottomInfo, ui.progressBar]) expect(box.y + box.height).toBeLessThanOrEqual(ui.bottomNav!.y);
    expect(platformUi('shorts').bottomNav).toBeUndefined();
  });

  it('draws no Reels top bar', () => {
    expect(platformUi('reels').topBar).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(PLATFORM_LAYOUTS.reels.scrims.topAlpha).toBe(0);
  });

  it.each(PLATFORM_IDS)('%s: fitted captions leave room before the action column', (id) => {
    const { info } = PLATFORM_LAYOUTS[id];
    const column = platformUi(id).actionColumn;
    expect(column.x - (info.box.x + info.maxWidth)).toBeGreaterThanOrEqual(110);
    expect(info.box.x + info.maxWidth).toBeLessThanOrEqual(info.box.x + info.box.width);
  });
});

describe('PLATFORM_SAFE_ZONES', () => {
  it.each(PLATFORM_IDS)('%s: clears its UI by 16 px and leaves a spare row above the caption', (id) => {
    for (const nav of [false, true]) {
      const zone = platformSafeZone(id, { bottomNav: nav });
      const rect = safeZoneRect(zone);
      const ui = platformUi(id, { bottomNav: nav });
      for (const [region, box] of Object.entries(ui)) {
        expect(intersects(rect, grow(box, 16)), `${id} ${region}`).toBe(false);
      }
      expect(ui.bottomInfo.y - (rect.y + rect.height)).toBeGreaterThanOrEqual(64);
      expect(rect.width).toBeGreaterThan(800);
      expect(rect.height).toBeGreaterThan(nav ? 1100 : 1200);
    }
  });

  it("never undercuts Meta's published Reels figures (top 14% ≈ 250 px, sides 6% ≈ 65 px)", () => {
    const reels = PLATFORM_SAFE_ZONES.reels;
    expect(reels.top).toBeGreaterThanOrEqual(250);
    expect(reels.left).toBeGreaterThanOrEqual(65);
    expect(reels.right).toBeGreaterThanOrEqual(65);
  });

  it('unions to the largest inset per side', () => {
    expect(unionSafeZone()).toEqual({ top: 250, right: 170, bottom: 460, left: 65 });
    expect(unionSafeZone(['reels', 'tiktok'])).toEqual({ top: 250, right: 150, bottom: 460, left: 65 });
    expect(unionSafeZone(['tiktok'])).toEqual(PLATFORM_SAFE_ZONES.tiktok);
    expect(unionSafeZone([])).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    const union = safeZoneRect(unionSafeZone());
    for (const id of PLATFORM_IDS) expect(inside(safeZoneRect(PLATFORM_SAFE_ZONES[id]), union)).toBe(true);
  });

  it('converts insets to a rect', () => {
    expect(safeZoneRect({ top: 250, right: 160, bottom: 410, left: 65 })).toEqual({ x: 65, y: 250, width: 855, height: 1260 });
    expect(safeZoneRect({ top: 10, right: 10, bottom: 10, left: 10 }, { width: 100, height: 50 })).toEqual({ x: 10, y: 10, width: 80, height: 30 });
  });
});

describe('platformUiHits', () => {
  it('reports the UI groups a rect overlaps', () => {
    expect(platformUiHits('tiktok', { x: 300, y: 600, width: 400, height: 400 })).toEqual([]);
    const lowerRight = platformUiHits('tiktok', { x: 900, y: 1200, width: 100, height: 100 });
    expect(lowerRight.map((h) => h.region)).toEqual(['actionColumn']);
    expect(lowerRight[0]!.overlap.x).toBe(950);
    expect(platformUiHits('tiktok', { x: 0, y: 1850, width: 1080, height: 70 }).map((h) => h.region)).toEqual(['bottomNav']);
    const fullWidthBottom = platformUiHits('reels', { x: 0, y: 1700, width: 1080, height: 220 }).map((h) => h.region);
    expect(fullWidthBottom).toEqual(expect.arrayContaining(['actionColumn', 'bottomInfo', 'progressBar']));
    expect(platformUiHits('reels', { x: 0, y: 1850, width: 1080, height: 70 }, { bottomNav: true }).map((h) => h.region)).toContain('bottomNav');
  });
});

describe('parsePlatformList', () => {
  it('parses, normalizes, and dedupes', () => {
    expect(parsePlatformList('reels, TikTok,reels')).toEqual(['reels', 'tiktok']);
    expect(parsePlatformList('shorts')).toEqual(['shorts']);
  });

  it('rejects unknown or empty lists', () => {
    expect(() => parsePlatformList('reels,snap')).toThrow(/Unknown platform "snap"/);
    expect(() => parsePlatformList(' , ')).toThrow(/Unknown platform/);
  });
});
