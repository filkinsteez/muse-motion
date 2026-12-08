import { describe, expect, it } from 'vitest';
import { DEFAULT_PHONE_RESTS, getAnchor, PLACEHOLDER_DEVICE_ASPECT } from './defaults';
import { FORMATS, safeRect } from './formats';
import { contains, intersection, intersects, normToRect, phoneRestRect, plateRect } from './geometry';
import type { Participant } from './schema';

const plate = { width: 3852, height: 2152 };

describe('geometry', () => {
  it('plateRect covers 16x9 and contains-then-scales in vertical formats', () => {
    const cover = plateRect(plate, { mode: 'cover', scale: 1, offsetX: 0, offsetY: 0 }, FORMATS['16x9']);
    expect(cover.height).toBeCloseTo(1080, 6);
    expect(cover.width).toBeGreaterThanOrEqual(1920);
    expect(cover.x + cover.width / 2).toBeCloseTo(960, 6);

    const vertical = plateRect(plate, { mode: 'contain', scale: 1.6, offsetX: 0, offsetY: 140 }, FORMATS['9x16']);
    expect(vertical.width).toBeCloseTo(1080 * 1.6, 6);
    expect(vertical.x).toBeCloseTo((1080 - 1728) / 2, 6);
    expect(vertical.y).toBeCloseTo((1920 - vertical.height) / 2 + 140, 6);
  });

  it('normToRect maps plate-normalized zones into frame px', () => {
    const within = { x: -324, y: 617, width: 1728, height: 965 };
    expect(normToRect({ x: 0.5, y: 0.5, width: 0.25, height: 0.1 }, within)).toEqual({
      x: -324 + 864,
      y: 617 + 482.5,
      width: 432,
      height: 96.5,
    });
  });

  it('intersection, intersects, contains', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const b = { x: 50, y: 60, width: 100, height: 100 };
    const touching = { x: 100, y: 0, width: 10, height: 10 };
    expect(intersects(a, b)).toBe(true);
    expect(intersection(a, b)).toEqual({ x: 50, y: 60, width: 50, height: 40 });
    expect(intersects(a, touching)).toBe(false);
    expect(intersection(a, touching)).toBeNull();
    expect(contains(a, { x: 10, y: 10, width: 90, height: 90 })).toBe(true);
    expect(contains(a, b)).toBe(false);
  });

  it('phoneRestRect centers the device on its rest point', () => {
    const rect = phoneRestRect(DEFAULT_PHONE_RESTS['9x16'], PLACEHOLDER_DEVICE_ASPECT);
    expect(rect.height).toBe(1240);
    expect(rect.width).toBeCloseTo(1240 * PLACEHOLDER_DEVICE_ASPECT, 6);
    expect(rect.x + rect.width / 2).toBeCloseTo(540, 6);
    expect(rect.y).toBeCloseTo(340, 6);
  });

  it('default anchors alternate sides inside the safe area', () => {
    const p: Participant = {
      id: 'p',
      kind: 'agent',
      displayName: 'P',
      ownerLabel: 'P',
      color: { bubbleFill: '#fff', bubbleText: '#000', label: '#333' },
      sceneAnchors: {},
    };
    for (const format of Object.values(FORMATS)) {
      const safe = safeRect(format.id);
      const left = getAnchor(p, 0, format);
      const right = getAnchor(p, 1, format);
      expect(left).toMatchObject({ align: 'left', x: safe.x });
      expect(right).toMatchObject({ align: 'right', x: safe.x + safe.width });
      expect(right.y).toBeGreaterThan(left.y);
      expect(left.y).toBeGreaterThanOrEqual(safe.y);
      expect(left.maxWidth).toBeLessThanOrEqual(safe.width);
    }
    const explicit = { x: 1, y: 2, align: 'center' as const, maxWidth: 3 };
    expect(getAnchor({ ...p, sceneAnchors: { '4x5': explicit } }, 0, FORMATS['4x5'])).toBe(explicit);
  });
});
