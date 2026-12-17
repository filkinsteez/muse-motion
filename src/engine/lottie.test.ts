import { describe, expect, it } from 'vitest';
import { alphaBounds, lottieCompFrames, lottieFrameAt, lottieLastFrame, parseLottieMeta } from './lottie';

describe('alphaBounds', () => {
  it('finds the drawn pixels and ignores near-transparent antialiasing below the threshold', () => {
    const w = 6;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const paint = (x: number, y: number, a: number) => (rgba[(y * w + x) * 4 + 3] = a);
    paint(1, 1, 255);
    paint(4, 2, 128);
    paint(5, 3, 4);
    expect(alphaBounds(rgba, w, h)).toEqual({ x: 1, y: 1, width: 4, height: 2 });
    expect(alphaBounds(new Uint8ClampedArray(w * h * 4), w, h)).toBeNull();
  });
});

const doc = (over: Record<string, unknown> = {}) => ({ v: '5.12.2', fr: 60, ip: 0, op: 90, w: 1920, h: 1080, layers: [], ...over });

describe('parseLottieMeta', () => {
  it('reads canvas size, own frame rate, and duration from op - ip', () => {
    expect(parseLottieMeta(doc())).toEqual({ width: 1920, height: 1080, fps: 60, frameCount: 90, durationSec: 1.5 });
    expect(parseLottieMeta(doc({ ip: 10, op: 40, fr: 30 }))).toMatchObject({ fps: 30, frameCount: 30, durationSec: 1 });
  });

  it('rejects documents that are not Bodymovin animations', () => {
    expect(parseLottieMeta(null)).toBeNull();
    expect(parseLottieMeta({ name: 'package.json' })).toBeNull();
    expect(parseLottieMeta(doc({ layers: undefined }))).toBeNull();
    expect(parseLottieMeta(doc({ op: 0 }))).toBeNull();
    expect(parseLottieMeta(doc({ fr: 0 }))).toBeNull();
  });
});

describe('lottieFrameAt', () => {
  const asset = { fps: 60, frameCount: 90 };

  it('draws nothing before the start frame, then starts at the Lottie in point', () => {
    expect(lottieFrameAt(1.74, 1.75, 24, asset)).toBeNull();
    expect(lottieFrameAt(1.75, 1.75, 24, asset)).toBe(0);
  });

  it("maps composition frames onto the Lottie's own clock (60 fps Lottie in a 24 fps comp = 2.5 frames per frame)", () => {
    expect(lottieFrameAt(2, 0, 24, asset)).toBe(5);
    expect(lottieFrameAt(2.5, 0, 24, asset)).toBe(6.25);
    expect(lottieFrameAt(4, 2, 24, { fps: 24, frameCount: 48 })).toBe(2);
  });

  it('holds the last drawable frame once the animation ends', () => {
    expect(lottieLastFrame(asset)).toBe(89);
    expect(lottieFrameAt(35.6, 0, 24, asset)).toBe(89);
    expect(lottieFrameAt(500, 0, 24, asset)).toBe(89);
    expect(lottieCompFrames(24, asset)).toBeCloseTo(35.6, 5);
  });
});
