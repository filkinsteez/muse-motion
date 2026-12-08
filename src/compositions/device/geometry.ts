import type { Asset, DeviceSpec, PhoneBeat, Project, Rect } from '../../engine/schema';
import type { FormatSpec } from '../../engine/formats';
import { deviceAspect, getPhoneRest, THREAD_SCREEN } from '../../engine/defaults';
import { phoneRestRect } from '../../engine/geometry';
import { getAsset } from '../../engine/timeline';

export interface RoundedRect extends Rect {
  radius: number;
}

/** iPhone-class display corner radius, in screen points of the 393 pt wide screen. */
export const SCREEN_CORNER_RADIUS = 55;

// Placeholder device proportions, in screen points unless noted.
const MIN_BORDER = 8;
const METAL_SHARE = 0.42; // titanium band as a share of the border seen from the front; the rest is black glass
const ISLAND = { width: 126, height: 37, top: 11 };
const BUTTON_PROTRUSION = 2.6;
const BUTTON_OVERLAP = 4;
const BUTTONS: { side: 'left' | 'right'; from: number; to: number }[] = [
  { side: 'left', from: 0.18, to: 0.226 }, // action button (fractions of body height)
  { side: 'left', from: 0.289, to: 0.356 }, // volume up
  { side: 'left', from: 0.385, to: 0.452 }, // volume down
  { side: 'right', from: 0.277, to: 0.393 }, // side button
];

export interface PlaceholderDeviceLayout {
  kind: 'placeholder';
  body: RoundedRect;
  /** Outer edge of the black glass border (inner edge of the titanium band). */
  glass: RoundedRect;
  /** Display aperture: exactly 393:852, whole-pixel origin. */
  screen: RoundedRect;
  /** Frame px per screen point. */
  scale: number;
  island: RoundedRect;
  buttons: (Rect & { side: 'left' | 'right' })[];
}

export type DeviceAsset = Asset & { device: DeviceSpec; width: number; height: number };

export interface AssetDeviceLayout {
  kind: 'asset';
  asset: DeviceAsset;
  /** Where the device image is drawn. */
  body: Rect;
  screen: RoundedRect;
  /** Frame px per device-image px. */
  scale: number;
}

export type DeviceLayout = PlaceholderDeviceLayout | AssetDeviceLayout;

export function usableDeviceAsset(asset: Asset | undefined): DeviceAsset | undefined {
  if (!asset || asset.kind !== 'device' || !asset.device || !asset.width || !asset.height) return undefined;
  return asset as DeviceAsset;
}

/**
 * Placeholder device fitted to the rest rect. The border is uniform, so the body keeps the rest
 * rect's aspect while the aperture stays exactly 393:852.
 */
export function placeholderDeviceLayout(rest: Rect): PlaceholderDeviceLayout {
  const sw = THREAD_SCREEN.width;
  const sh = THREAD_SCREEN.height;
  const aspect = rest.width / rest.height;
  const borderPt = aspect < 1 ? Math.max(MIN_BORDER, (aspect * sh - sw) / (2 * (1 - aspect))) : MIN_BORDER;

  const width = Math.max(1, Math.round((sw * rest.height) / (sh + 2 * borderPt)));
  const scale = width / sw;
  const height = sh * scale;
  const x = Math.round(rest.x + rest.width / 2 - width / 2);
  const y = Math.round(rest.y + rest.height / 2 - height / 2);
  const screen: RoundedRect = { x, y, width, height, radius: SCREEN_CORNER_RADIUS * scale };

  const border = borderPt * scale;
  const blackBorder = border * (1 - METAL_SHARE);
  const body = grow(screen, border);
  const glass = grow(screen, blackBorder);

  const island: RoundedRect = {
    x: x + ((sw - ISLAND.width) / 2) * scale,
    y: y + ISLAND.top * scale,
    width: ISLAND.width * scale,
    height: ISLAND.height * scale,
    radius: (ISLAND.height / 2) * scale,
  };

  const protrusion = BUTTON_PROTRUSION * scale;
  const overlap = BUTTON_OVERLAP * scale;
  const buttons = BUTTONS.map(({ side, from, to }) => ({
    side,
    x: side === 'left' ? body.x - protrusion : body.x + body.width - overlap,
    y: body.y + body.height * from,
    width: protrusion + overlap,
    height: body.height * (to - from),
  }));

  return { kind: 'placeholder', body, glass, screen, scale, island, buttons };
}

/**
 * Device image fitted to the rest rect height. The image is offset so the aperture origin lands on
 * whole pixels; the frame and the screen share that origin, so they can't drift apart.
 */
export function assetDeviceLayout(rest: Rect, asset: DeviceAsset): AssetDeviceLayout {
  const scale = rest.height / asset.height;
  const spec = asset.device.screen;
  const x = Math.round(rest.x + spec.x * scale);
  const y = Math.round(rest.y + spec.y * scale);
  return {
    kind: 'asset',
    asset,
    scale,
    body: { x: x - spec.x * scale, y: y - spec.y * scale, width: asset.width * scale, height: asset.height * scale },
    screen: { x, y, width: spec.width * scale, height: spec.height * scale, radius: spec.radius * scale },
  };
}

/** Device geometry at rest for a beat in a format, frame px. Falls back to the placeholder when the asset is unusable. */
export function deviceLayout(project: Project, beat: PhoneBeat, format: FormatSpec): DeviceLayout {
  const rest = phoneRestRect(getPhoneRest(beat, format), deviceAspect(project, beat));
  const asset = beat.device.kind === 'asset' ? usableDeviceAsset(getAsset(project, beat.device.asset)) : undefined;
  return asset ? assetDeviceLayout(rest, asset) : placeholderDeviceLayout(rest);
}

export function phoneScreenRect(project: Project, beat: PhoneBeat, format: FormatSpec): Rect {
  const { x, y, width, height } = deviceLayout(project, beat, format).screen;
  return { x, y, width, height };
}

/** Everything the device draws at rest (body, buttons, soft shadow, label), frame px. */
export function deviceBounds(layout: DeviceLayout): Rect {
  return grow(layout.body, layout.body.height * 0.12);
}

export function grow<T extends Rect>(rect: T, by: number): T & { radius: number } {
  const radius = 'radius' in rect && typeof rect.radius === 'number' ? Math.max(0, rect.radius + by) : 0;
  return { ...rect, x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by, radius };
}
