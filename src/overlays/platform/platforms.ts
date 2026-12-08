import { intersection } from '../../engine/geometry.js';
import type { Rect } from '../../engine/schema.js';
import { PLATFORM_LAYOUTS, REELS_NAV_HEIGHT, columnBox } from './layouts.js';

export type PlatformId = 'reels' | 'tiktok' | 'shorts';
export const PLATFORM_IDS: readonly PlatformId[] = ['reels', 'tiktok', 'shorts'];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  reels: 'Instagram Reels',
  tiktok: 'TikTok',
  shorts: 'YouTube Shorts',
};

export const PLATFORM_SHORT_LABELS: Record<PlatformId, string> = { reels: 'Reels', tiktok: 'TikTok', shorts: 'Shorts' };

/** Overlays, layouts, and safe zones are defined on this 9:16 canvas (the 9x16 format). */
export const PLATFORM_CANVAS = { width: 1080, height: 1920 } as const;

/** Insets from each canvas edge, the same shape as FormatSpec['safe']. */
export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Content-safe insets at 1080x1920 for organic posts (see RESEARCH.md). Each clears its layout's UI by at least
 * 16 px, leaves one extra 64 px row above the caption block for labels and chips, and never undercuts Meta's
 * published Reels figures (top 14% ≈ 250 px, sides 6% ≈ 65 px). Paid Reels placements need bottom 670 (35%).
 * TikTok's include its bottom tab bar, which the overlay always draws.
 */
export const PLATFORM_SAFE_ZONES: Record<PlatformId, SafeInsets> = {
  reels: { top: 250, right: 150, bottom: 390, left: 65 },
  tiktok: { top: 220, right: 150, bottom: 460, left: 60 },
  shorts: { top: 230, right: 170, bottom: 430, left: 60 },
};

export type PlatformUiRegionId = 'topBar' | 'actionColumn' | 'bottomInfo' | 'progressBar' | 'bottomNav';

export interface PlatformUiRegions {
  /** Zero-size when the platform draws no top bar (Reels). */
  topBar: Rect;
  actionColumn: Rect;
  bottomInfo: Rect;
  progressBar: Rect;
  /** TikTok always; Reels when its tab bar is shown. */
  bottomNav?: Rect;
}

export interface PlatformLayoutOptions {
  /** Reels: draw Instagram's tab bar over the bottom of the video, which lifts the rest of the bottom UI. TikTok always draws its own. */
  bottomNav?: boolean;
}

export function isPlatformId(value: unknown): value is PlatformId {
  return typeof value === 'string' && (PLATFORM_IDS as readonly string[]).includes(value);
}

/** Parses 'reels,tiktok'; throws on unknown ids. */
export function parsePlatformList(value: string): PlatformId[] {
  const items = value
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const unknown = items.filter((item) => !isPlatformId(item));
  if (!items.length || unknown.length) {
    throw new Error(`Unknown platform "${unknown.join(', ') || value}". Use one or more of: ${PLATFORM_IDS.join(', ')}.`);
  }
  return [...new Set(items as PlatformId[])];
}

/** How far the bottom UI moves up for the options (the Reels tab bar). */
export function bottomLift(id: PlatformId, opts: PlatformLayoutOptions = {}): number {
  return id === 'reels' && opts.bottomNav ? REELS_NAV_HEIGHT : 0;
}

/** Bounding boxes of each UI group as drawn by PlatformOverlay, in canvas px. */
export function platformUi(id: PlatformId, opts: PlatformLayoutOptions = {}): PlatformUiRegions {
  const layout = PLATFORM_LAYOUTS[id];
  const lift = bottomLift(id, opts);
  const up = (r: Rect): Rect => ({ ...r, y: r.y - lift });
  const regions: PlatformUiRegions = {
    topBar: { ...layout.topBar },
    actionColumn: up(columnBox(layout)),
    bottomInfo: up(layout.info.box),
    progressBar: up({ x: 0, y: layout.progress.y, width: PLATFORM_CANVAS.width, height: layout.progress.height }),
  };
  if (layout.nav) regions.bottomNav = { ...layout.nav };
  else if (lift) regions.bottomNav = { x: 0, y: PLATFORM_CANVAS.height - lift, width: PLATFORM_CANVAS.width, height: lift };
  return regions;
}

/** PLATFORM_SAFE_ZONES adjusted for the options (the Reels tab bar adds its height to the bottom inset). */
export function platformSafeZone(id: PlatformId, opts: PlatformLayoutOptions = {}): SafeInsets {
  const zone = PLATFORM_SAFE_ZONES[id];
  return { ...zone, bottom: zone.bottom + bottomLift(id, opts) };
}

/** The largest inset on each side across `ids`: content inside it clears every listed platform's UI. */
export function unionSafeZone(ids: readonly PlatformId[] = PLATFORM_IDS): SafeInsets {
  return ids.reduce<SafeInsets>(
    (acc, id) => {
      const zone = PLATFORM_SAFE_ZONES[id];
      return {
        top: Math.max(acc.top, zone.top),
        right: Math.max(acc.right, zone.right),
        bottom: Math.max(acc.bottom, zone.bottom),
        left: Math.max(acc.left, zone.left),
      };
    },
    { top: 0, right: 0, bottom: 0, left: 0 },
  );
}

export function safeZoneRect(insets: SafeInsets, canvas: { width: number; height: number } = PLATFORM_CANVAS): Rect {
  return {
    x: insets.left,
    y: insets.top,
    width: canvas.width - insets.left - insets.right,
    height: canvas.height - insets.top - insets.bottom,
  };
}

export interface PlatformUiHit {
  region: PlatformUiRegionId;
  overlap: Rect;
}

/** UI groups that `rect` (canvas px) overlaps, with the overlapping area. */
export function platformUiHits(id: PlatformId, rect: Rect, opts: PlatformLayoutOptions = {}): PlatformUiHit[] {
  const hits: PlatformUiHit[] = [];
  for (const [region, box] of Object.entries(platformUi(id, opts)) as [PlatformUiRegionId, Rect][]) {
    const overlap = intersection(rect, box);
    if (overlap) hits.push({ region, overlap });
  }
  return hits;
}
