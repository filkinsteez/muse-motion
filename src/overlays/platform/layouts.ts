import type { Rect } from '../../engine/schema';
import type { IconName } from './icons';
import type { PlatformId } from './platforms';

// Approximate 2025–2026 player layouts on the 1080x1920 canvas (see RESEARCH.md for sources and caveats).
// The viewer is modeled as the full 9:16 frame with the app UI anchored to its edges, as in the platforms'
// own safe-zone templates. Sizes come from a 393 pt wide phone (about 2.75 canvas px per pt).

export type ColumnItem =
  | { kind: 'icon'; icon: IconName; cy: number; size: number; count?: string }
  /** TikTok: profile circle with a follow badge hanging off its bottom edge. */
  | { kind: 'avatar'; cy: number; size: number }
  /** TikTok: spinning record with cover art. */
  | { kind: 'audioDisc'; cy: number; size: number }
  /** Reels and Shorts: square audio cover. */
  | { kind: 'audioThumb'; cy: number; size: number };

export interface InfoLayout {
  /** Bounding box of the username, caption, and audio rows. */
  box: Rect;
  /** Caption lines are fitted to this width (from box.x), "… more" included. */
  maxWidth: number;
  /** Row centers. */
  usernameY: number;
  captionY: [number, number];
  audioY: number;
  avatar?: number;
  handle: string;
  handleSize: number;
  pill?: { label: string; x: number; width: number; height: number; style: 'outline' | 'solid' };
  caption: [string, string];
  captionSize: number;
  audio: string;
  audioSize: number;
}

export interface PlatformLayout {
  /** Zero-size when the platform draws no top bar. */
  topBar: Rect;
  column: {
    cx: number;
    /** Widest element, count labels included. */
    width: number;
    countSize: number;
    /** Space between an icon's box and its count label. */
    countGap: number;
    iconStyle: 'stroke' | 'fill';
    /** Stroke width of outline icons, in 24-unit grid units. */
    iconStroke: number;
    items: ColumnItem[];
  };
  info: InfoLayout;
  progress: { y: number; height: number; fill: string; track: string };
  scrims: { topHeight: number; topAlpha: number; bottomFrom: number; bottomAlpha: number };
  /** A tab bar that is always drawn over the bottom of the video (TikTok). */
  nav?: Rect;
}

/** Instagram's tab bar, drawn over the bottom of the video on 9:16 screens (optional). */
export const REELS_NAV_HEIGHT = 140;

const CAPTION: [string, string] = ['Get more done together with Muse.', 'Your Muses coordinate the back-and-forth'];

export const PLATFORM_LAYOUTS: Record<PlatformId, PlatformLayout> = {
  reels: {
    // The "Reels ∨" + camera header only shows on the first video of a session, so none is drawn.
    topBar: { x: 0, y: 0, width: 0, height: 0 },
    column: {
      cx: 1004,
      width: 112,
      countSize: 30,
      countGap: 10,
      iconStyle: 'stroke',
      iconStroke: 1.65,
      items: [
        { kind: 'icon', icon: 'heart', cy: 1352, size: 64, count: '12.3K' },
        { kind: 'icon', icon: 'commentRound', cy: 1480, size: 62, count: '482' },
        { kind: 'icon', icon: 'send', cy: 1606, size: 60, count: '1,024' },
        { kind: 'icon', icon: 'moreH', cy: 1722, size: 50 },
        { kind: 'audioThumb', cy: 1830, size: 60 },
      ],
    },
    info: {
      box: { x: 40, y: 1610, width: 740, height: 256 },
      maxWidth: 740,
      usernameY: 1648,
      captionY: [1724, 1772],
      audioY: 1838,
      avatar: 72,
      handle: 'muse',
      handleSize: 38,
      pill: { label: 'Follow', x: 252, width: 136, height: 56, style: 'outline' },
      caption: CAPTION,
      captionSize: 36,
      audio: 'muse · Original audio',
      audioSize: 32,
    },
    progress: { y: 1914, height: 6, fill: '#ffffff', track: 'rgba(255,255,255,0.32)' },
    scrims: { topHeight: 320, topAlpha: 0, bottomFrom: 1420, bottomAlpha: 0.36 },
  },
  tiktok: {
    topBar: { x: 300, y: 134, width: 744, height: 66 },
    column: {
      cx: 1006,
      width: 112,
      countSize: 31,
      countGap: 10,
      iconStyle: 'fill',
      iconStroke: 2,
      items: [
        { kind: 'avatar', cy: 1010, size: 104 },
        { kind: 'icon', icon: 'heart', cy: 1160, size: 80, count: '12.3K' },
        { kind: 'icon', icon: 'commentDots', cy: 1300, size: 76, count: '482' },
        { kind: 'icon', icon: 'bookmark', cy: 1438, size: 72, count: '2,051' },
        { kind: 'icon', icon: 'share', cy: 1574, size: 76, count: '311' },
        { kind: 'audioDisc', cy: 1724, size: 92 },
      ],
    },
    info: {
      box: { x: 36, y: 1544, width: 760, height: 214 },
      maxWidth: 760,
      usernameY: 1572,
      captionY: [1632, 1682],
      audioY: 1736,
      handle: '@muse',
      handleSize: 40,
      caption: CAPTION,
      captionSize: 37,
      audio: 'Original audio · muse',
      audioSize: 34,
    },
    progress: { y: 1778, height: 4, fill: 'rgba(255,255,255,0.9)', track: 'rgba(255,255,255,0.22)' },
    scrims: { topHeight: 230, topAlpha: 0.14, bottomFrom: 1420, bottomAlpha: 0.34 },
    nav: { x: 0, y: 1784, width: 1080, height: 136 },
  },
  shorts: {
    topBar: { x: 856, y: 130, width: 196, height: 76 },
    column: {
      cx: 994,
      width: 128,
      countSize: 32,
      countGap: 18,
      iconStyle: 'fill',
      iconStroke: 2,
      items: [
        { kind: 'icon', icon: 'thumbUp', cy: 1062, size: 86, count: '12K' },
        { kind: 'icon', icon: 'thumbDown', cy: 1222, size: 86, count: 'Dislike' },
        { kind: 'icon', icon: 'commentLines', cy: 1382, size: 86, count: '482' },
        { kind: 'icon', icon: 'share', cy: 1542, size: 86, count: 'Share' },
        { kind: 'icon', icon: 'remix', cy: 1702, size: 86, count: 'Remix' },
        { kind: 'audioThumb', cy: 1846, size: 80 },
      ],
    },
    info: {
      box: { x: 36, y: 1576, width: 860, height: 278 },
      maxWidth: 780,
      usernameY: 1614,
      captionY: [1696, 1748],
      audioY: 1826,
      avatar: 72,
      handle: '@muse',
      handleSize: 40,
      pill: { label: 'Subscribe', x: 292, width: 196, height: 66, style: 'solid' },
      caption: CAPTION,
      captionSize: 38,
      audio: 'Original audio',
      audioSize: 34,
    },
    progress: { y: 1914, height: 6, fill: '#ff2a3d', track: 'rgba(255,255,255,0.32)' },
    scrims: { topHeight: 300, topAlpha: 0.22, bottomFrom: 1280, bottomAlpha: 0.42 },
  },
};

/** Follow badge diameter on the TikTok avatar. */
export function avatarBadge(avatarSize: number): number {
  return Math.round(avatarSize * 0.44);
}

/** Center y of the count label under an icon. */
export function countY(item: { cy: number; size: number }, column: PlatformLayout['column']): number {
  return item.cy + item.size / 2 + column.countGap + column.countSize / 2;
}

/** Bounding box of the action column, icons and count labels included. */
export function columnBox(layout: PlatformLayout): Rect {
  const { column } = layout;
  let top = Infinity;
  let bottom = -Infinity;
  for (const item of column.items) {
    top = Math.min(top, item.cy - item.size / 2);
    let itemBottom = item.cy + item.size / 2;
    if (item.kind === 'icon' && item.count) itemBottom = countY(item, column) + column.countSize / 2;
    if (item.kind === 'avatar') itemBottom += avatarBadge(item.size) / 2;
    bottom = Math.max(bottom, itemBottom);
  }
  return { x: column.cx - column.width / 2, y: top, width: column.width, height: bottom - top };
}
