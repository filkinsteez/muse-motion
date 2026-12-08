import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_DEVICE_ASPECT, THREAD_SCREEN } from '../../engine/defaults';
import { phoneRestRect } from '../../engine/geometry';
import type { Asset } from '../../engine/schema';
import {
  assetDeviceLayout,
  deviceBounds,
  placeholderDeviceLayout,
  SCREEN_CORNER_RADIUS,
  usableDeviceAsset,
} from './geometry';

const SCREEN_RATIO = THREAD_SCREEN.width / THREAD_SCREEN.height;

const RESTS = [
  { cx: 540, cy: 880, height: 1400 },
  { cx: 960, cy: 532, height: 940 },
  { cx: 540, cy: 650, height: 1180 },
  { cx: 333.3, cy: 777.7, height: 1001.5 },
];

describe('placeholderDeviceLayout', () => {
  for (const rest of RESTS) {
    const rect = phoneRestRect(rest, PLACEHOLDER_DEVICE_ASPECT);
    const layout = placeholderDeviceLayout(rect);
    const { body, glass, screen, island } = layout;

    it(`keeps the aperture exactly 393:852 (height ${rest.height})`, () => {
      expect(screen.width / screen.height).toBeCloseTo(SCREEN_RATIO, 12);
      expect(layout.scale).toBeCloseTo(screen.width / THREAD_SCREEN.width, 12);
    });

    it(`puts the aperture on whole pixels (height ${rest.height})`, () => {
      expect(Number.isInteger(screen.x)).toBe(true);
      expect(Number.isInteger(screen.y)).toBe(true);
      expect(Number.isInteger(screen.width)).toBe(true);
    });

    it(`fills the rest rect (height ${rest.height})`, () => {
      expect(Math.abs(body.height - rect.height)).toBeLessThan(1.5);
      expect(Math.abs(body.width - rect.width)).toBeLessThan(1.5);
      expect(Math.abs(body.x + body.width / 2 - (rect.x + rect.width / 2))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(body.y + body.height / 2 - (rect.y + rect.height / 2))).toBeLessThanOrEqual(0.5);
    });

    it(`uses concentric corner radii (height ${rest.height})`, () => {
      expect(screen.radius / screen.width).toBeCloseTo(SCREEN_CORNER_RADIUS / THREAD_SCREEN.width, 12);
      expect(body.radius - screen.radius).toBeCloseTo(screen.x - body.x, 9);
      expect(glass.radius - screen.radius).toBeCloseTo(screen.x - glass.x, 9);
      expect(glass.x).toBeGreaterThan(body.x);
      expect(glass.x).toBeLessThan(screen.x);
    });

    it(`keeps the Dynamic Island centered at the top of the screen (height ${rest.height})`, () => {
      expect(island.x + island.width / 2).toBeCloseTo(screen.x + screen.width / 2, 9);
      expect(island.y).toBeGreaterThan(screen.y);
      expect(island.y + island.height).toBeLessThan(screen.y + screen.height * 0.08);
    });
  }

  it('keeps a minimum border when the aspect is narrower than the screen', () => {
    const layout = placeholderDeviceLayout({ x: 0, y: 0, width: 400, height: 1000 });
    expect(layout.screen.x - layout.body.x).toBeGreaterThan(0);
    expect(layout.screen.width / layout.screen.height).toBeCloseTo(SCREEN_RATIO, 12);
  });

  it('bounds cover the body with margin for the shadow and label', () => {
    const layout = placeholderDeviceLayout(phoneRestRect(RESTS[0]!, PLACEHOLDER_DEVICE_ASPECT));
    const bounds = deviceBounds(layout);
    expect(bounds.y).toBeLessThan(layout.body.y);
    expect(bounds.y + bounds.height).toBeGreaterThan(layout.body.y + layout.body.height * 1.08);
  });
});

describe('assetDeviceLayout', () => {
  const asset: Asset = {
    id: 'device-test',
    kind: 'device',
    path: 'assets/devices/test.png',
    width: 1500,
    height: 3000,
    device: { screen: { x: 90, y: 80, width: 1320, height: 2840, radius: 180 } },
    source: { type: 'file' },
  };

  it('accepts only device assets with a size and a screen spec', () => {
    expect(usableDeviceAsset(asset)).toBe(asset);
    expect(usableDeviceAsset({ ...asset, device: undefined })).toBeUndefined();
    expect(usableDeviceAsset({ ...asset, width: undefined })).toBeUndefined();
    expect(usableDeviceAsset({ ...asset, kind: 'image' })).toBeUndefined();
    expect(usableDeviceAsset(undefined)).toBeUndefined();
  });

  it('scales the aperture with the image and keeps them locked together', () => {
    const rest = phoneRestRect({ cx: 540.3, cy: 900.7, height: 1401 }, 0.5);
    const layout = assetDeviceLayout(rest, usableDeviceAsset(asset)!);
    const k = 1401 / 3000;
    expect(layout.scale).toBeCloseTo(k, 12);
    expect(Number.isInteger(layout.screen.x)).toBe(true);
    expect(Number.isInteger(layout.screen.y)).toBe(true);
    expect(layout.screen.x - layout.body.x).toBeCloseTo(90 * k, 9);
    expect(layout.screen.y - layout.body.y).toBeCloseTo(80 * k, 9);
    expect(layout.screen.width).toBeCloseTo(1320 * k, 9);
    expect(layout.screen.radius).toBeCloseTo(180 * k, 9);
    expect(Math.abs(layout.body.x - rest.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(layout.body.y - rest.y)).toBeLessThanOrEqual(0.5);
  });
});
