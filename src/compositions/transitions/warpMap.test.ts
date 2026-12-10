import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import type { Beat, BeatTransition, Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { DEFAULT_MOTION_BLUR, MAX_ADAPTIVE_SAMPLES, samplesForFrame, shutterBounds } from '../../../server/render/motionBlur';
import { opticalRadialRatio, sampleBeatTransition } from './lensWarp';
import {
  clearWarpMapCache,
  computeOpticalWarpField,
  encodeRgbPng,
  getOpticalWarpMap,
  resolveOpticalWarpFilter,
  WARP_MAP_REF_FOV_RAD,
  warpMapDimensions,
} from './warpMap';

function decodeDataUrlPng(dataUrl: string): PNG {
  expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  const b64 = dataUrl.slice('data:image/png;base64,'.length);
  return PNG.sync.read(Buffer.from(b64, 'base64'));
}

describe('encodeRgbPng', () => {
  it('writes valid RFC-2083 RGB PNG bytes decodable by pngjs across small and multi-block sizes', () => {
    const w = 160;
    const h = 90;
    const rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        rgb[i] = (x * 3) & 0xff;
        rgb[i + 1] = (y * 5) & 0xff;
        rgb[i + 2] = 128;
      }
    }
    const pngBytes = encodeRgbPng(w, h, rgb);
    const decoded = PNG.sync.read(Buffer.from(pngBytes));
    expect(decoded.width).toBe(w);
    expect(decoded.height).toBe(h);
    for (let y = 0; y < h; y += 17) {
      for (let x = 0; x < w; x += 23) {
        const src = (y * w + x) * 3;
        const dst = (y * w + x) * 4;
        expect(decoded.data[dst]).toBe(rgb[src]);
        expect(decoded.data[dst + 1]).toBe(rgb[src + 1]);
        expect(decoded.data[dst + 2]).toBe(128);
        expect(decoded.data[dst + 3]).toBe(255);
      }
    }
  });
});

describe('optical radial displacement maps', () => {
  it('keeps every displaced sample strictly inside [0, W] x [0, H] for both directions, all formats, and off-center focus', () => {
    clearWarpMapCache();
    const formats = [
      [1920, 1080],
      [1080, 1920],
      [1080, 1350],
    ] as const;
    const focuses = [
      [0.5, 0.5],
      [0.2, 0.3],
      [0.85, 0.75],
      [0.0, 1.0],
    ] as const;

    for (const [vw, vh] of formats) {
      const dims = warpMapDimensions(vw, vh);
      expect(dims.mapWidth % 2).toBe(0);
      expect(dims.mapHeight % 2).toBe(0);

      for (const direction of ['in', 'out'] as const) {
        for (const [fx, fy] of focuses) {
          const beat = {
            durationFrames: 48,
            outTransition: {
              kind: 'lens-warp' as const,
              direction,
              durationFrames: 10,
              zoom: 2.05,
              warp: 1.0,
              focusX: fx,
              focusY: fy,
            },
          };
          const peakSample = sampleBeatTransition(beat, 48, 48);
          const spec = resolveOpticalWarpFilter({
            sample: peakSample,
            width: vw,
            height: vh,
            opaque: true,
          });
          expect(spec).not.toBeNull();
          const png = decodeDataUrlPng(spec!.map.dataUrl);
          expect(png.width).toBe(spec!.map.mapWidth);
          expect(png.height).toBe(spec!.map.mapHeight);

          // Simulate exact SVG `<feDisplacementMap>` + `<feOffset>` lookup across EVERY texel.
          const fxPx = spec!.map.focusX * vw;
          const fyPx = spec!.map.focusY * vh;
          let minXSrc = Infinity;
          let maxXSrc = -Infinity;
          let minYSrc = Infinity;
          let maxYSrc = -Infinity;
          let minDotX = Infinity;
          let minDotY = Infinity;
          for (let iy = 0; iy < png.height; iy++) {
            const y = ((iy + 0.5) / png.height) * vh;
            for (let ix = 0; ix < png.width; ix++) {
              const x = ((ix + 0.5) / png.width) * vw;
              const p = (iy * png.width + ix) * 4;
              const rByte = png.data[p]!;
              const gByte = png.data[p + 1]!;
              // Exact displacement after `<feOffset dx={neutralOffsetPx} dy={neutralOffsetPx}>`:
              const dx = spec!.feScale * (rByte / 255 - 0.5) - spec!.neutralOffsetPx;
              const dy = spec!.feScale * (gByte / 255 - 0.5) - spec!.neutralOffsetPx;
              const xSrc = x + dx;
              const ySrc = y + dy;

              if (xSrc < minXSrc) minXSrc = xSrc;
              if (xSrc > maxXSrc) maxXSrc = xSrc;
              if (ySrc < minYSrc) minYSrc = ySrc;
              if (ySrc > maxYSrc) maxYSrc = ySrc;

              // Every pixel pulls monotonically toward focus (zero UV folding across focus!).
              if (Math.abs(x - fxPx) > 12) {
                const dotX = (xSrc - fxPx) * (x - fxPx);
                if (dotX < minDotX) minDotX = dotX;
              }
              if (Math.abs(y - fyPx) > 12) {
                const dotY = (ySrc - fyPx) * (y - fyPx);
                if (dotY < minDotY) minDotY = dotY;
              }
            }
          }
          // Strictly inside viewport (allowing <= 1px 8-bit quantization margin at the boundary).
          expect(minXSrc).toBeGreaterThanOrEqual(-1.2);
          expect(maxXSrc).toBeLessThanOrEqual(vw + 1.2);
          expect(minYSrc).toBeGreaterThanOrEqual(-1.2);
          expect(maxYSrc).toBeLessThanOrEqual(vh + 1.2);
          expect(minDotX).toBeGreaterThanOrEqual(0);
          expect(minDotY).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('encodes exact neutral 128 at focus (zero center crease) and exact mirror symmetry across axes', () => {
    const fieldIn = computeOpticalWarpField({ width: 1920, height: 1080, direction: 'in', focusX: 0.5, focusY: 0.5 });
    const fieldOut = computeOpticalWarpField({ width: 1920, height: 1080, direction: 'out', focusX: 0.5, focusY: 0.5 });

    for (const field of [fieldIn, fieldOut]) {
      const { mapWidth: w, mapHeight: h, rgb } = field;
      // Exact mirror symmetry: left/right R channels sum to 256 (128 + d and 128 - d), G channels match.
      for (let iy = 0; iy < h; iy++) {
        for (let ix = 0; ix < w / 2; ix++) {
          const left = (iy * w + ix) * 3;
          const right = (iy * w + (w - 1 - ix)) * 3;
          expect(rgb[left]! + rgb[right]!).toBe(256);
          expect(rgb[left + 1]!).toBe(rgb[right + 1]!);
        }
      }
      // Top/bottom symmetry: G channels sum to 256, R channels match.
      for (let iy = 0; iy < h / 2; iy++) {
        for (let ix = 0; ix < w; ix++) {
          const top = (iy * w + ix) * 3;
          const bot = ((h - 1 - iy) * w + ix) * 3;
          expect(rgb[top]!).toBe(rgb[bot]!);
          expect(rgb[top + 1]! + rgb[bot + 1]!).toBe(256);
        }
      }
      // Center 4 texels around (0.5, 0.5) are neutral 128 for 'in' (zero crease!) and symmetric for 'out'.
      const cx0 = w / 2 - 1;
      const cy0 = h / 2 - 1;
      const cIdx = (cy0 * w + cx0) * 3;
      if (field === fieldIn) {
        expect(rgb[cIdx]).toBe(128);
        expect(rgb[cIdx + 1]).toBe(128);
      }
    }
  });

  it('matches exact target scale at focus for barrel pull-out (direction="out") and exact preScale for dive-in', () => {
    const outBeat = {
      durationFrames: 48,
      inTransition: { kind: 'lens-warp' as const, direction: 'out' as const, durationFrames: 12, zoom: 1.95, warp: 0.65 },
    };
    const sampleOut = sampleBeatTransition(outBeat, 0, 48);
    const specOut = resolveOpticalWarpFilter({ sample: sampleOut, width: 1920, height: 1080, opaque: true })!;
    expect(specOut).not.toBeNull();
    const expectedMCur = opticalRadialRatio(1.0, sampleOut.fovRad, 'out');
    expect(specOut.preScale).toBeCloseTo(sampleOut.scale / expectedMCur, 8);
    // At default 65% warp, fovRad === WARP_MAP_REF_FOV_RAD, so amp === 1.0 exactly!
    expect(sampleOut.fovRad).toBeCloseTo(WARP_MAP_REF_FOV_RAD, 8);
    expect(specOut.feScale).toBeCloseTo(specOut.map.peakRefPx * (255 / 127), 6);
    // Barrel pull-out suppresses single-map CA so mid-field subjects stay crisp without color fringing.
    expect(specOut.useChromaticAb).toBe(false);

    const inBeat = {
      durationFrames: 48,
      outTransition: { kind: 'lens-warp' as const, direction: 'in' as const, durationFrames: 12, zoom: 2.05, warp: 0.65 },
    };
    const sampleIn = sampleBeatTransition(inBeat, 48, 48);
    const specIn = resolveOpticalWarpFilter({ sample: sampleIn, width: 1920, height: 1080, opaque: true })!;
    expect(specIn.preScale).toBeCloseTo(sampleIn.scale, 10);
    expect(specIn.useChromaticAb).toBe(true);
    expect(specIn.feScaleR).toBeGreaterThan(specIn.feScale);
    expect(specIn.feScaleB).toBeLessThan(specIn.feScale);

    // Transparent overlay layers suppress multi-channel RGB CA to preserve exact premultiplied alpha.
    const specAlpha = resolveOpticalWarpFilter({ sample: sampleIn, width: 1920, height: 1080, opaque: false })!;
    expect(specAlpha.useChromaticAb).toBe(false);
  });

  it('reuses cached PNG data URLs across frames so <feImage> never reloads during playback', () => {
    clearWarpMapCache();
    const beat = {
      durationFrames: 48,
      outTransition: { kind: 'lens-warp' as const, direction: 'in' as const, durationFrames: 10, zoom: 2.05, warp: 0.75 },
    };
    const s1 = resolveOpticalWarpFilter({ sample: sampleBeatTransition(beat, 44, 48), width: 1920, height: 1080, opaque: true })!;
    const s2 = resolveOpticalWarpFilter({ sample: sampleBeatTransition(beat, 47, 48), width: 1920, height: 1080, opaque: true })!;
    const s3 = resolveOpticalWarpFilter({ sample: sampleBeatTransition(beat, 48, 48), width: 1920, height: 1080, opaque: true })!;

    expect(s1.map).toBe(s2.map);
    expect(s2.map).toBe(s3.map);
    expect(s1.map.dataUrl).toBe(s3.map.dataUrl);
    // Only the scalar `feScale` ramps smoothly frame-to-frame.
    expect(s2.feScale).toBeGreaterThan(s1.feScale);
    expect(s3.feScale).toBeGreaterThan(s2.feScale);

    const direct = getOpticalWarpMap({ width: 1920, height: 1080, direction: 'in', focusX: 0.5, focusY: 0.5 });
    expect(direct).toBe(s1.map);
  });

  it('returns null for velocity transitions and settled frames', () => {
    const velBeat = {
      durationFrames: 48,
      outTransition: { kind: 'velocity' as const, direction: 'in' as const, durationFrames: 10, zoom: 2.05, warp: 0.8 },
    };
    expect(resolveOpticalWarpFilter({ sample: sampleBeatTransition(velBeat, 46, 48), width: 1920, height: 1080, opaque: true })).toBeNull();
    expect(resolveOpticalWarpFilter({ sample: sampleBeatTransition(velBeat, 20, 48), width: 1920, height: 1080, opaque: true })).toBeNull();
  });
});

describe('motion blur adaptive sampling for lens-warp transitions', () => {
  it('boosts sub-frame sample counts on high-velocity warp cut frames across phone, scene, and card beats', () => {
    const warpOut: BeatTransition = { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 2.05, warp: 0.75 };
    const warpIn: BeatTransition = { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 1.62, warp: 0.75 };
    const base = createEmptyProject('warp-blur-test');
    const beats: Beat[] = [
      {
        id: 'scene',
        type: 'scene',
        durationFrames: 48,
        enabled: true,
        plateLayout: {},
        conversation: 'c',
        characterZones: [],
        outTransition: warpOut,
      },
      {
        id: 'card',
        type: 'card',
        durationFrames: 48,
        enabled: true,
        text: 'Muse',
        background: '#FFFFFF',
        color: '#111112',
        reveal: 'none',
        inTransition: warpIn,
      },
    ];
    const project: Project = {
      ...base,
      conversations: [{ id: 'c', variant: 'agent-agent', participants: [], lines: [] }],
      beats,
    };
    const tl = buildTimeline(project);
    const fmt = getFormat('16x9');

    // Settled scene mid-frame stays at base sample count (7).
    expect(samplesForFrame(project, tl, 20, 'combined', fmt, DEFAULT_MOTION_BLUR, shutterBounds(tl, 20, 'combined'))).toBe(7);
    // Peak outgoing warp frame (47) gets adaptive sub-frames > 7 (odd, <= MAX_ADAPTIVE_SAMPLES).
    const peakOut = samplesForFrame(project, tl, 47, 'combined', fmt, DEFAULT_MOTION_BLUR, shutterBounds(tl, 47, 'combined'));
    expect(peakOut).toBeGreaterThan(7);
    expect(peakOut % 2).toBe(1);
    expect(peakOut).toBeLessThanOrEqual(MAX_ADAPTIVE_SAMPLES);

    // Peak incoming card warp frame (48) also gets adaptive sub-frames > 7.
    const peakIn = samplesForFrame(project, tl, 48, 'combined', fmt, DEFAULT_MOTION_BLUR, shutterBounds(tl, 48, 'combined'));
    expect(peakIn).toBeGreaterThan(7);
    expect(peakIn % 2).toBe(1);
    expect(peakIn).toBeLessThanOrEqual(MAX_ADAPTIVE_SAMPLES);
  });
});
