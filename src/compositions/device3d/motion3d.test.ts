import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import type { DeviceOverlay, Phone3DKeyframePose, PhoneBeat } from '../../engine/schema';
import {
  computePhone3DPose,
  DEPTH_WORLD_SCALE,
  evaluateAndSortDeviceOverlays,
  evaluateKeyframePoses,
  phoneBeatPoseOpacity,
  smoothPoseRuns,
} from './motion3d';
import { PHONE_3D_ASPECT } from './specs';

const baseBeat: PhoneBeat = {
  id: 'p',
  type: 'phone',
  durationFrames: 96,
  device: { kind: 'webgl3d', finish: 'natural-titanium' },
  entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
  layout: { '9x16': { cx: 540, cy: 910, height: 1520 } },
  screen: [],
  screenStartFrame: 24,
  background: { kind: 'color', color: '#FFFFFF' },
};

const bounds = { x: 120, y: 120, width: 840, height: 1680 };

describe('computePhone3DPose', () => {
  it('starts at full 3/4 entrance turn and settles dead front-on at settleFrame', () => {
    const start = computePhone3DPose({ beat: baseBeat, frame: 0, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(start.arrival).toBe(0);
    expect(start.yawRad).toBeCloseTo((-42 * Math.PI) / 180, 6);
    expect(start.pitchRad).toBeCloseTo((-18 * Math.PI) / 180, 6);
    expect(start.rollRad).toBeCloseTo((-6 * Math.PI) / 180, 6);
    expect(start.isSettledFrontOn).toBe(false);

    // Mid-entrance (frames 5, 8, 12, 16) shows monotonic, clearly visible 3/4 turn with zero overshoot
    const f5 = computePhone3DPose({ beat: baseBeat, frame: 5, fps: 24, bounds, format: FORMATS['9x16'] });
    const f8 = computePhone3DPose({ beat: baseBeat, frame: 8, fps: 24, bounds, format: FORMATS['9x16'] });
    const f12 = computePhone3DPose({ beat: baseBeat, frame: 12, fps: 24, bounds, format: FORMATS['9x16'] });
    const f16 = computePhone3DPose({ beat: baseBeat, frame: 16, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(Math.abs(f5.yawRad)).toBeGreaterThan((20 * Math.PI) / 180);
    expect(Math.abs(f8.yawRad)).toBeGreaterThan((12 * Math.PI) / 180);
    expect(Math.abs(f12.yawRad)).toBeGreaterThan((5 * Math.PI) / 180);
    expect(Math.abs(f16.yawRad)).toBeGreaterThan((1 * Math.PI) / 180);
    expect(Math.abs(f8.yawRad)).toBeLessThan(Math.abs(f5.yawRad));
    expect(Math.abs(f12.yawRad)).toBeLessThan(Math.abs(f8.yawRad));
    expect(Math.abs(f16.yawRad)).toBeLessThan(Math.abs(f12.yawRad));
    expect(f16.yawRad).toBeLessThan(0);

    // Settled at frame 20 (strictly before screenStartFrame = 24)
    const settled = computePhone3DPose({ beat: baseBeat, frame: 20, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(settled.txPx).toBe(0);
    expect(settled.tyPx).toBe(0);
    expect(settled.yawRad).toBe(0);
    expect(settled.pitchRad).toBe(0);
    expect(settled.rollRad).toBe(0);
    expect(settled.isSettledFrontOn).toBe(true);
  });

  it('supports optional deterministic holdFloatDeg parallax without drift at settleFrame', () => {
    const floating: PhoneBeat = {
      ...baseBeat,
      device: { kind: 'webgl3d', finish: 'natural-titanium', turn: { holdFloatDeg: 2 } },
    };
    const atSettle = computePhone3DPose({ beat: floating, frame: 20, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(atSettle.yawRad).toBe(0);

    const a = computePhone3DPose({ beat: floating, frame: 44, fps: 24, bounds, format: FORMATS['9x16'] });
    const b = computePhone3DPose({ beat: floating, frame: 44, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(a).toEqual(b);
    expect(Math.abs(a.yawRad)).toBeGreaterThan(0);
    expect(Math.abs(a.yawRad)).toBeLessThanOrEqual((2.1 * Math.PI) / 180);
  });

  it('applies symmetric exit turn when beat.exit is configured', () => {
    const exiting: PhoneBeat = {
      ...baseBeat,
      exit: { direction: 'bottom', startFrame: 76, durationFrames: 20, easing: 'easeOutQuint' },
    };
    const hold = computePhone3DPose({ beat: exiting, frame: 60, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(hold.isSettledFrontOn).toBe(true);

    const midExit = computePhone3DPose({ beat: exiting, frame: 86, fps: 24, bounds, format: FORMATS['9x16'] });
    expect(midExit.departure).toBeGreaterThan(0);
    expect(midExit.yawRad).toBeGreaterThan(0);
  });

  it('computes continuous fractional punchIn dolly scale and vertical focus offset', () => {
    const restRect = { x: 215, y: 280, width: 650, height: 1360 };
    const punched: PhoneBeat = {
      ...baseBeat,
      punchIn: { startFrame: 60, durationFrames: 18, scale: 1.48, focusY: 0.23, easing: 'easeInOutCubic' },
    };
    const before = computePhone3DPose({ beat: punched, frame: 59, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    expect(before.punchScale).toBe(1);
    expect(before.punchOffsetY).toBe(0);

    const f69 = computePhone3DPose({ beat: punched, frame: 69, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    const f69q = computePhone3DPose({ beat: punched, frame: 69.25, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    expect(f69.punchScale).toBeCloseTo(1.24, 5);
    expect(f69q.punchScale).toBeGreaterThan(f69.punchScale);

    const after = computePhone3DPose({ beat: punched, frame: 78, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    expect(after.punchScale).toBeCloseTo(1.48, 6);
    expect(after.punchOffsetY).toBeCloseTo((0.5 - 0.23) * restRect.height * 0.48, 6);
    expect(after.isSettledFrontOn).toBe(true);
  });

  it('plays a match punch-in on the dolly: ramp, cut at the same zoom speed, ease onto the scale', () => {
    const restRect = { x: 215, y: 280, width: 650, height: 1360 };
    const matched: PhoneBeat = {
      ...baseBeat,
      punchIn: { startFrame: 60, durationFrames: 0, scale: 1.48, focusY: 0.23, mode: 'match', rampFrames: 6, easeFrames: 10 },
    };
    const pose = (frame: number) => computePhone3DPose({ beat: matched, frame, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    const ln = (frame: number) => Math.log(pose(frame).punchScale);
    const h = 1e-6;

    expect(pose(54).punchScale).toBe(1);
    expect(pose(57).punchScale).toBeGreaterThan(1);
    expect(pose(59).punchOffsetY).toBe(0);
    expect(pose(60 - 1e-9).punchScale).toBeCloseTo(1.48 ** 0.2, 6);
    expect(pose(60).punchScale).toBeCloseTo(1.48 ** 0.76, 9);
    expect(pose(60).punchOffsetY).toBeCloseTo((0.5 - 0.23) * restRect.height * (1.48 ** 0.76 - 1), 6);
    expect((ln(60 + h) - ln(60)) / h).toBeCloseTo((ln(60 - h) - ln(60 - 2 * h)) / h, 5);

    const landed = pose(70);
    expect(landed.punchScale).toBe(1.48);
    expect(landed.punchProgress).toBe(1);
    expect(landed.punchOffsetY).toBeCloseTo((0.5 - 0.23) * restRect.height * 0.48, 6);
    expect(landed.isSettledFrontOn).toBe(true);
  });

  it('cross-matches 3D rotation continuously across the match cut with exact C1 velocity match and per-format overrides', () => {
    const restRect = { x: 215, y: 280, width: 650, height: 1360 };
    const DEG = Math.PI / 180;
    const crossMatched: PhoneBeat = {
      ...baseBeat,
      durationFrames: 131,
      device: {
        kind: 'webgl3d',
        finish: 'black-titanium',
        turn: { yawStartDeg: -45, yawEndDeg: -14, pitchStartDeg: 28, pitchEndDeg: 11, rollStartDeg: -14, rollEndDeg: -4.5, holdFloatDeg: 0 },
      },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
      punchIn: {
        startFrame: 35,
        durationFrames: 0,
        scale: 1.8,
        focusY: 0.989,
        yawDeg: 13,
        pitchDeg: 5,
        rollDeg: -1.5,
        formats: { '16x9': { scale: 1.65, focusY: 0.92, yawDeg: 12, pitchDeg: 6, rollDeg: -2 } },
        mode: 'match',
        rampFrames: 14,
        easeFrames: 24,
      },
    };
    const pose9 = (frame: number) => computePhone3DPose({ beat: crossMatched, frame, fps: 24, bounds, format: FORMATS['9x16'], restRect });
    const pose16 = (frame: number) => computePhone3DPose({ beat: crossMatched, frame, fps: 24, bounds, format: FORMATS['16x9'], restRect });
    const h = 1e-5;

    // Wide shot stays angled before cut (never flat 0°)
    expect(pose9(24).yawRad).toBeLessThan(-10 * DEG);
    expect(pose9(34).yawRad).toBeLessThan(-5 * DEG);

    // At cut (f35): crosses cleanly past 0° into positive hero yaw with exact C1 velocity match!
    const beforeCut = pose9(35 - 1e-6);
    const atCut = pose9(35);
    expect(beforeCut.yawRad).toBeLessThan(0);
    expect(atCut.yawRad).toBeGreaterThan(4 * DEG);
    expect(atCut.yawRad).toBeLessThan(13 * DEG);

    const vIn = (pose9(35 - h).yawRad - pose9(35 - 2 * h).yawRad) / h;
    const vOut = (pose9(35 + h).yawRad - pose9(35).yawRad) / h;
    expect(vIn).toBeGreaterThan(0);
    expect(vOut).toBeCloseTo(vIn, 4);

    // Settles at cut + easeFrames (f59) onto exact target hero tilt
    const settled9 = pose9(59);
    expect(settled9.yawRad).toBeCloseTo(13 * DEG, 5);
    expect(settled9.pitchRad).toBeCloseTo(-5 * DEG, 5);
    expect(settled9.rollRad).toBeCloseTo(-1.5 * DEG, 5);

    // 16:9 uses its own independent scale and tilt overrides
    const settled16 = pose16(59);
    expect(settled16.yawRad).toBeCloseTo(12 * DEG, 5);
    expect(settled16.punchScale).toBeCloseTo(1.65, 6);
  });

  it('glides monotonically with asymptotic drift across the entire request-phone beat (never oscillates, never dead-stops)', () => {
    const restRect = { x: 215, y: 280, width: 650, height: 1360 };
    const beat: PhoneBeat = {
      ...baseBeat,
      durationFrames: 131,
      device: {
        kind: 'webgl3d',
        finish: 'black-titanium',
        turn: { yawStartDeg: -45, yawEndDeg: -14, pitchStartDeg: 28, pitchEndDeg: 11, rollStartDeg: -14, rollEndDeg: -4.5, holdFloatDeg: 1.5 },
      },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
      punchIn: {
        startFrame: 35,
        durationFrames: 0,
        scale: 1.8,
        focusY: 0.989,
        yawDeg: 13,
        pitchDeg: 5,
        rollDeg: -1.5,
        mode: 'match',
        rampFrames: 14,
        easeFrames: 24,
      },
    };
    const yawAt = (f: number) => computePhone3DPose({ beat, frame: f, fps: 24, bounds, format: FORMATS['9x16'], restRect }).yawRad;

    // Strictly monotonic across ALL 131 frames (entrance -> ramp -> cross-cut -> ease -> asymptotic hold), zero reversals!
    for (let f = 0; f < 130; f++) {
      expect(yawAt(f + 1)).toBeGreaterThan(yawAt(f));
    }
    // Still subtly gliding near the end of the beat (never fully dead-stopped)
    expect(yawAt(130) - yawAt(110)).toBeGreaterThan((0.03 * Math.PI) / 180);
  });

  it('keeps square-to-camera payoff-phone at 0°/0°/0° with a monotonic subtle push-in, and glides monotonically if tilted', () => {
    const restRect = { x: 10, y: 40, width: 1060, height: 2207 };
    const squarePayoff: PhoneBeat = {
      ...baseBeat,
      id: 'payoff-phone',
      durationFrames: 68,
      device: { kind: 'webgl3d', finish: 'natural-titanium' },
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'easeOutQuint' },
      punchIn: { mode: 'zoom', startFrame: 0, durationFrames: 68, scale: 1.045, focusX: 0.5, focusY: 0.35, easing: 'easeOutCubic' },
    };
    let prevScale = 0;
    for (let f = 0; f < 68; f++) {
      const p = computePhone3DPose({ beat: squarePayoff, frame: f, fps: 24, bounds, format: FORMATS['9x16'], restRect });
      expect(p.yawRad).toBe(0);
      expect(p.pitchRad).toBe(0);
      expect(p.rollRad).toBe(0);
      expect(p.punchScale).toBeGreaterThan(prevScale);
      prevScale = p.punchScale;
    }
    expect(prevScale).toBeLessThanOrEqual(1.045);

    // Optional close-up tilted payoff with holdFloatDeg also drifts strictly monotonically (zero oscillation)
    const tiltedPayoff: PhoneBeat = {
      ...squarePayoff,
      punchIn: undefined,
      device: {
        kind: 'webgl3d',
        finish: 'natural-titanium',
        turn: { yawStartDeg: -8, yawEndDeg: -8, pitchStartDeg: 5, pitchEndDeg: 5, rollStartDeg: 1.5, rollEndDeg: 1.5, holdFloatDeg: 1.8 },
      },
    };
    const pYaw = (f: number) => computePhone3DPose({ beat: tiltedPayoff, frame: f, fps: 24, bounds, format: FORMATS['9x16'], restRect }).yawRad;
    for (let f = 0; f < 67; f++) {
      expect(pYaw(f + 1)).toBeGreaterThan(pYaw(f));
    }
    expect(pYaw(67) - pYaw(55)).toBeGreaterThan((0.03 * Math.PI) / 180);
  });

  it('sustains perceptible scale and 3D rotational motion through the final 48 frames of request-phone and payoff-phone', () => {
    const DEG = Math.PI / 180;
    const reqRect = { x: 215, y: 280, width: 650, height: 1360 };
    const requestPhone: PhoneBeat = {
      ...baseBeat,
      id: 'request-phone',
      durationFrames: 131,
      device: {
        kind: 'webgl3d',
        finish: 'black-titanium',
        turn: { yawStartDeg: -45, yawEndDeg: -14, pitchStartDeg: 28, pitchEndDeg: 11, rollStartDeg: -14, rollEndDeg: -4.5, holdFloatDeg: 1.5 },
      },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
      punchIn: {
        startFrame: 35,
        durationFrames: 0,
        scale: 1.8,
        focusX: 0.5,
        focusY: 0.989,
        yawDeg: 13,
        pitchDeg: 5,
        rollDeg: -1.5,
        formats: { '16x9': { scale: 1.65, focusX: 0.5, focusY: 0.92, yawDeg: 12, pitchDeg: 6, rollDeg: -2 } },
        mode: 'match',
        rampFrames: 16,
        easeFrames: 96,
      },
    };

    for (const fmtId of ['9x16', '16x9'] as const) {
      const poseAt = (f: number) =>
        computePhone3DPose({ beat: requestPhone, frame: f, fps: 24, bounds, format: FORMATS[fmtId], restRect: reqRect });
      // Strictly monotonic yaw across all 131 frames and strictly monotonic scale across all post-cut frames
      for (let f = 0; f < 130; f++) {
        expect(poseAt(f + 1).yawRad).toBeGreaterThan(poseAt(f).yawRad);
        if (f >= 35) expect(poseAt(f + 1).punchScale).toBeGreaterThan(poseAt(f).punchScale);
      }
      // Final 48 frames (2 full seconds, f83 -> f130) stay visibly alive in both scale and 3D turn
      const p83 = poseAt(83);
      const p107 = poseAt(107);
      const p130 = poseAt(130);
      expect((p130.punchScale / p83.punchScale - 1) * 100).toBeGreaterThan(1.8);
      expect((p130.punchScale / p107.punchScale - 1) * 100).toBeGreaterThan(0.9);
      expect((p130.yawRad - p83.yawRad) / DEG).toBeGreaterThan(1.5);
      expect((p130.yawRad - p107.yawRad) / DEG).toBeGreaterThan(0.75);
    }

    // Payoff-phone at 68f, 96f, and 120f stays square-to-camera (0°/0°/0° for anti-snap homography) with live push-in to N-1
    const payoffRect = { x: 10, y: 40, width: 1060, height: 2207 };
    for (const durationFrames of [68, 96, 120]) {
      const payoff: PhoneBeat = {
        ...baseBeat,
        id: 'payoff-phone',
        durationFrames,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'easeOutQuint' },
        punchIn: { mode: 'zoom', startFrame: 0, durationFrames, scale: 1.045, focusX: 0.5, focusY: 0.35, easing: 'easeOutCubic' },
      };
      const poseAt = (f: number) =>
        computePhone3DPose({ beat: payoff, frame: f, fps: 24, bounds, format: FORMATS['9x16'], restRect: payoffRect });
      for (let f = 0; f < durationFrames - 1; f++) {
        const a = poseAt(f);
        const b = poseAt(f + 1);
        expect(a.yawRad).toBe(0);
        expect(a.pitchRad).toBe(0);
        expect(a.rollRad).toBe(0);
        expect(b.punchScale).toBeGreaterThan(a.punchScale);
      }
      const pStart48 = poseAt(durationFrames - 48);
      const pEnd = poseAt(durationFrames - 1);
      const pPrev = poseAt(durationFrames - 2);
      expect((pEnd.punchScale / pStart48.punchScale - 1) * 100).toBeGreaterThan(1.2);
      expect(pEnd.punchScale - pPrev.punchScale).toBeGreaterThan(1e-4);
    }

    // Post-cut hold (mode: 'cut' with holdFloatDeg) also glides monotonically across the final 48 frames
    const cutHold: PhoneBeat = {
      ...baseBeat,
      durationFrames: 120,
      device: {
        kind: 'webgl3d',
        finish: 'black-titanium',
        turn: { yawStartDeg: -42, yawEndDeg: -12, pitchStartDeg: 20, pitchEndDeg: 8, rollStartDeg: -10, rollEndDeg: -3, holdFloatDeg: 1.5 },
      },
      punchIn: { startFrame: 30, durationFrames: 0, scale: 1.7, focusY: 0.9, yawDeg: 12, pitchDeg: 4, rollDeg: -1, mode: 'cut' },
    };
    const cutYaw = (f: number) => computePhone3DPose({ beat: cutHold, frame: f, fps: 24, bounds, format: FORMATS['9x16'], restRect: reqRect }).yawRad;
    for (let f = 30; f < 119; f++) {
      expect(cutYaw(f + 1)).toBeGreaterThan(cutYaw(f));
    }
    expect((cutYaw(119) - cutYaw(71)) / DEG).toBeGreaterThan(0.8);
  });

  it('interpolates Phone3DKeyframePose layout, rotation, depth recession, opacity, and orbital arcX/arcY smoothly', () => {
    const DEG = Math.PI / 180;
    const poseBeat: PhoneBeat = {
      ...baseBeat,
      durationFrames: 120,
      device: {
        kind: 'webgl3d',
        finish: 'cobalt',
        turn: { yawStartDeg: 0, yawEndDeg: -6, pitchStartDeg: 0, pitchEndDeg: 3, rollStartDeg: 0, rollEndDeg: 0, holdFloatDeg: 0 },
      },
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
      poses: [
        {
          id: 'recede',
          startFrame: 40,
          durationFrames: 20,
          easing: 'linear',
          layout: { '16x9': { cx: 640, cy: 560, height: 680 } },
          yawDeg: -14,
          pitchDeg: 5,
          rollDeg: -2,
          depth: -1,
          arcX: -0.5,
          arcY: 0.05,
          opacity: 0.55,
        },
      ],
    };

    const before = computePhone3DPose({ beat: poseBeat, frame: 39, fps: 24, bounds, format: FORMATS['16x9'] });
    expect(before.cx).toBe(960);
    expect(before.cy).toBe(540);
    expect(before.height).toBe(880);
    expect(before.depth).toBe(0);
    expect(before.opacity).toBe(1);
    expect(before.tzWorld).toBe(0);
    expect(before.activePoseId).toBeNull();

    // Exact midpoint e = 0.5: linear midpoint PLUS full sin(pi/2) = 1 orbital bow!
    const mid = computePhone3DPose({ beat: poseBeat, frame: 50, fps: 24, bounds, format: FORMATS['16x9'] });
    const midHeight = 780;
    expect(mid.height).toBeCloseTo(midHeight, 5);
    expect(mid.cx).toBeCloseTo(800 - 0.5 * midHeight * PHONE_3D_ASPECT, 4);
    expect(mid.cy).toBeCloseTo(550 + 0.05 * midHeight, 4);
    expect(mid.depth).toBeCloseTo(-0.5, 5);
    expect(mid.tzWorld).toBeCloseTo(-0.5 * DEPTH_WORLD_SCALE, 5);
    expect(mid.opacity).toBeCloseTo(0.775, 5);
    expect(mid.yawRad).toBeCloseTo(-10 * DEG, 5);
    expect(mid.activePoseId).toBe('recede');

    // Settled at frame 60 (e = 1, sin(pi) = 0 -> orbital bow returns to 0!)
    const after = computePhone3DPose({ beat: poseBeat, frame: 60, fps: 24, bounds, format: FORMATS['16x9'] });
    expect(after.cx).toBeCloseTo(640, 5);
    expect(after.cy).toBeCloseTo(560, 5);
    expect(after.height).toBeCloseTo(680, 5);
    expect(after.depth).toBe(-1);
    expect(after.tzWorld).toBeCloseTo(-DEPTH_WORLD_SCALE, 5);
    expect(after.opacity).toBeCloseTo(0.55, 5);
    expect(after.yawRad).toBeCloseTo(-14 * DEG, 5);
    expect(after.pitchRad).toBeCloseTo(-5 * DEG, 5);
    expect(after.rollRad).toBeCloseTo(-2 * DEG, 5);
    expect(after.activePoseId).toBe('recede');
  });

  it('dynamically depth-sorts Focus Swap (A -> B) overlays, flips zIndex cleanly at e = 0.5 while laterally separated, and transfers elevation shadow', () => {
    const phoneA: DeviceOverlay = {
      id: 'phone-a',
      label: 'Phone A',
      enabled: true,
      startFrame: 0,
      durationFrames: 120,
      lane: 0,
      zOrder: 0,
      device: { kind: 'webgl3d', finish: 'cobalt' },
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
      poses: [
        {
          id: 'swap-a',
          startFrame: 40,
          durationFrames: 24,
          easing: 'easeInOutCubic',
          layout: { '16x9': { cx: 630, cy: 560, height: 670 } },
          yawDeg: -14,
          depth: -1,
          arcX: -0.55,
          opacity: 0.55,
        },
      ],
      screen: [],
      screenStartFrame: 0,
    };

    const phoneB: DeviceOverlay = {
      id: 'phone-b',
      label: 'Phone B',
      enabled: true,
      startFrame: 0,
      durationFrames: 120,
      lane: 1,
      zOrder: 1,
      device: { kind: 'webgl3d', finish: 'terracotta' },
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 1290, cy: 560, height: 670 } },
      poses: [
        { id: 'init-b', startFrame: 0, durationFrames: 0, easing: 'easeInOutCubic', depth: -1, opacity: 0.55 },
        {
          id: 'swap-b',
          startFrame: 40,
          durationFrames: 24,
          easing: 'easeInOutCubic',
          layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
          yawDeg: 5,
          depth: 0,
          arcX: 0.55,
          opacity: 1,
        },
      ],
      screen: [],
      screenStartFrame: 0,
    };

    const evalAt = (frame: number) =>
      evaluateAndSortDeviceOverlays({
        overlays: [
          { overlay: phoneA, index: 0 },
          { overlay: phoneB, index: 1 },
        ],
        frame,
        fps: 24,
        format: FORMATS['16x9'],
      });

    // Pre-swap (f30): Phone A is front hero (zIndex 21, opacity 1, elevation shadow), Phone B is recessed back (zIndex 20, opacity 0.55)
    const pre = evalAt(30);
    expect(pre.map((x) => [x.overlay.id, x.zIndex])).toEqual([
      ['phone-b', 20],
      ['phone-a', 21],
    ]);
    expect(pre[0]!.opacity).toBeCloseTo(0.55, 5);
    expect(pre[0]!.hasBehind).toBe(false);
    expect(pre[1]!.opacity).toBe(1);
    expect(pre[1]!.hasBehind).toBe(true);
    expect(pre[1]!.depthShadowStrength).toBe(1);

    // Just before midpoint (f51): Phone A still in front
    expect(evalAt(51).map((x) => x.overlay.id)).toEqual(['phone-b', 'phone-a']);

    // Exact midpoint (f52, e = 0.5): phones are widely separated horizontally (no collision!) and zIndex flips cleanly once
    const mid = evalAt(52);
    const midA = mid.find((x) => x.overlay.id === 'phone-a')!;
    const midB = mid.find((x) => x.overlay.id === 'phone-b')!;
    const phoneW = midA.pose.height * PHONE_3D_ASPECT;
    expect(midB.pose.cx - midA.pose.cx).toBeGreaterThan(phoneW);
    expect(mid.map((x) => x.overlay.id)).toEqual(['phone-a', 'phone-b']);

    // Post-swap (f70): Phone B is front hero (zIndex 21, opacity 1, elevation shadow), Phone A is recessed back (zIndex 20, opacity 0.55)
    const post = evalAt(70);
    expect(post.map((x) => [x.overlay.id, x.zIndex])).toEqual([
      ['phone-a', 20],
      ['phone-b', 21],
    ]);
    expect(post[0]!.opacity).toBeCloseTo(0.55, 5);
    expect(post[0]!.hasBehind).toBe(false);
    expect(post[1]!.opacity).toBe(1);
    expect(post[1]!.hasBehind).toBe(true);
    expect(post[1]!.depthShadowStrength).toBe(1);
  });
});

describe('poseInterpolation: smooth', () => {
  const format = FORMATS['16x9'];
  const camBeat = (poses: Phone3DKeyframePose[], poseInterpolation?: PhoneBeat['poseInterpolation']): PhoneBeat => ({
    ...baseBeat,
    durationFrames: 120,
    entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
    layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
    poses,
    poseInterpolation,
  });
  const at = (beat: PhoneBeat, frame: number) => evaluateKeyframePoses({ beat, frame, format, wideYaw: 0, widePitch: 0, wideRoll: 0 });
  const velocity = (beat: PhoneBeat, frame: number, key: 'cx' | 'cy' | 'height') => (at(beat, frame + 0.01)[key] - at(beat, frame - 0.01)[key]) / 0.02;
  const pose = (id: string, startFrame: number, durationFrames: number, layout: { cx?: number; cy: number; height?: number }): Phone3DKeyframePose => ({
    id,
    startFrame,
    durationFrames,
    easing: 'easeInOutSoft',
    layout: { '16x9': { cx: layout.cx ?? 960, cy: layout.cy, height: layout.height ?? 880 } },
  });

  it('renders exactly like eased poses when nothing chains, and eased stays the default', () => {
    const apart = [pose('a', 10, 20, { cy: 400 }), pose('b', 40, 20, { cy: 200 }), { id: 'fade', startFrame: 80, durationFrames: 0, easing: 'linear' as const, opacity: 0 }];
    const chained = [pose('a', 10, 20, { cy: 400 }), pose('b', 30, 20, { cy: 200 })];
    for (let f = 0; f <= 100; f += 0.5) {
      expect(at(camBeat(apart, 'smooth'), f)).toEqual(at(camBeat(apart, 'eased'), f));
      expect(at(camBeat(chained), f)).toEqual(at(camBeat(chained, 'eased'), f));
    }
  });

  it('glides through a chained waypoint at speed and lands on each target at its end frame', () => {
    const poses = [pose('a', 10, 20, { cy: 400 }), pose('b', 30, 24, { cy: 200, height: 1000 })];
    const smooth = camBeat(poses, 'smooth');
    const eased = camBeat(poses, 'eased');
    expect(at(smooth, 30).cy).toBeCloseTo(400, 9);
    expect(at(smooth, 30).activePoseId).toBe('b');
    expect(at(smooth, 54)).toEqual(at(eased, 54));

    expect(Math.abs(velocity(eased, 30, 'cy'))).toBeLessThan(0.05);
    let peak = 0;
    for (let f = 11; f < 54; f++) peak = Math.max(peak, Math.abs(velocity(smooth, f, 'cy')));
    expect(Math.abs(velocity(smooth, 30, 'cy'))).toBeGreaterThan(0.6 * peak);
    // Same speed arriving at and leaving the waypoint (C1), never reversing.
    const before = velocity(smooth, 29.98, 'cy');
    const after = velocity(smooth, 30.02, 'cy');
    expect(Math.abs(before - after)).toBeLessThan(0.02 * Math.abs(before));
    for (let f = 10; f <= 54; f += 0.25) expect(velocity(smooth, f, 'cy')).toBeLessThanOrEqual(1e-6);
  });

  it('keeps holds dead still before, between and after glides', () => {
    const poses = [pose('a', 10, 20, { cy: 400 }), pose('b', 30, 20, { cy: 200 }), pose('c', 70, 20, { cy: 600, cx: 900 })];
    const beat = camBeat(poses, 'smooth');
    const rest = at(beat, 0);
    for (let f = 0; f <= 10; f += 0.5) expect(at(beat, f)).toEqual({ ...rest, activePoseId: f >= 10 ? 'a' : null });
    const held = at(beat, 50);
    expect(held.cy).toBe(200);
    for (let f = 50; f <= 70; f += 0.5) expect(at(beat, f)).toEqual({ ...held, activePoseId: f >= 70 ? 'c' : 'b' });
    for (const f of [10, 50, 70, 90]) expect(Math.abs(velocity(beat, f, 'cy'))).toBeLessThan(0.05);
  });

  it('slows only the channel that turns around while the others keep moving through the waypoint', () => {
    const poses = [pose('rise', 10, 20, { cy: 300, height: 1000 }), pose('push', 30, 20, { cy: 500, height: 1300 })];
    const beat = camBeat(poses, 'smooth');
    expect(at(beat, 30).cy).toBeCloseTo(300, 9);
    expect(Math.abs((at(beat, 30.001).cy - at(beat, 29.999).cy) / 0.002)).toBeLessThan(0.01);
    expect(velocity(beat, 30, 'height')).toBeGreaterThan(3);
    for (let f = 10; f <= 50; f += 0.5) {
      expect(at(beat, f).cy).toBeGreaterThanOrEqual(300 - 1e-9);
      expect(at(beat, f).height).toBeLessThanOrEqual(1300 + 1e-9);
    }
  });

  it('chains a pose that starts at or before the previous end, but not across gaps, cuts, or poses it contains', () => {
    const ids = (runs: Phone3DKeyframePose[][]) => runs.map((run) => run.map((p) => p.id));
    expect(ids(smoothPoseRuns([pose('a', 0, 20, { cy: 1 }), pose('b', 20, 10, { cy: 2 }), pose('c', 28, 10, { cy: 3 })]))).toEqual([['a', 'b', 'c']]);
    expect(ids(smoothPoseRuns([pose('a', 0, 20, { cy: 1 }), pose('b', 21, 10, { cy: 2 })]))).toEqual([['a'], ['b']]);
    expect(ids(smoothPoseRuns([pose('cut', 0, 0, { cy: 1 }), pose('a', 0, 20, { cy: 2 })]))).toEqual([['cut'], ['a']]);
    expect(ids(smoothPoseRuns([pose('a', 0, 20, { cy: 1 }), pose('inside', 5, 10, { cy: 2 })]))).toEqual([['a'], ['inside']]);
  });
});

describe('phoneBeatPoseOpacity', () => {
  it('is 1 without poses and fades through an opacity-only pose while the previous layout pose finishes', () => {
    const format = FORMATS['9x16'];
    expect(phoneBeatPoseOpacity(baseBeat, 50, format)).toBe(1);
    const beat: PhoneBeat = {
      ...baseBeat,
      poses: [
        { id: 'pull-back', startFrame: 40, durationFrames: 40, easing: 'easeInOutSine', layout: { '9x16': { cx: 540, cy: 960, height: 1200 } } },
        { id: 'fade-through', startFrame: 86, durationFrames: 10, easing: 'easeInOutSine', opacity: 0 },
      ],
    };
    expect(phoneBeatPoseOpacity(beat, 85, format)).toBe(1);
    const mid = phoneBeatPoseOpacity(beat, 91, format);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    expect(phoneBeatPoseOpacity(beat, 95, format)).toBeLessThan(0.03);
    expect(phoneBeatPoseOpacity(beat, 96, format)).toBe(0);
  });
});
