import { describe, expect, it } from 'vitest';
import type { BeatTransition } from '../../engine/schema';
import {
  BASE_CAMERA_3D_FOV_DEG,
  DEFAULT_DIVE_ZOOM,
  DEFAULT_STUDIO_ZOOM,
  DEFAULT_TRANSITION_WARP,
  effectiveTransitionDurations,
  MAX_CAMERA_3D_FOV_DEG,
  MAX_CHROMATIC_AB_PX,
  MAX_OPTICAL_FOV_RAD,
  mirrorUv,
  opticalRadialRatio,
  sampleBeatTransition,
  sampleOpticalShutterChord,
  sampleOpticalUv,
  SCALE_WHIP_CUT_SLOPE,
  SCALE_WHIP_EXP,
  SCALE_WHIP_POWER,
  transitionCutLogVelocity,
  transitionHasEffect,
  transitionScaleEase,
  transitionWarpEnvelope,
  WARP_WHIP_CUT_SLOPE,
  WARP_WHIP_EXP,
  WARP_WHIP_POWER,
  whipEaseIn,
  whipEaseInDerivative,
  whipEaseOut,
} from './lensWarp';

function beatWith(opts: { durationFrames?: number; inTransition?: BeatTransition; outTransition?: BeatTransition }) {
  return {
    durationFrames: opts.durationFrames ?? 48,
    inTransition: opts.inTransition,
    outTransition: opts.outTransition,
  };
}

describe('sampleBeatTransition', () => {
  it('returns exact identity outside transition windows and when transitions are absent or none', () => {
    const plain = beatWith({});
    for (const f of [0, 10, 24.5, 47, 48]) {
      expect(sampleBeatTransition(plain, f)).toEqual({
        active: false,
        edge: null,
        progress: 0,
        scale: 1,
        warpStrength: 0,
        fovRad: 0,
        direction: 'in',
        focusX: 0.5,
        focusY: 0.5,
        logVelocity: 0,
        chromaticAbPx: 0,
        camera3dFovDeg: BASE_CAMERA_3D_FOV_DEG,
        shutterVelocity: 0,
        offsetY: 0,
      });
    }

    const disabled = beatWith({
      inTransition: { kind: 'none', direction: 'in', durationFrames: 10, zoom: 0.72, warp: 0.8 },
      outTransition: { kind: 'none', direction: 'in', durationFrames: 8, zoom: 2.4, warp: 0.8 },
    });
    for (const f of [0, 4, 24, 44, 47.5]) {
      const s = sampleBeatTransition(disabled, f);
      expect(s.active).toBe(false);
      expect(s.edge).toBeNull();
      expect(s.scale).toBe(1);
      expect(s.warpStrength).toBe(0);
      expect(s.fovRad).toBe(0);
      expect(s.logVelocity).toBe(0);
      expect(s.chromaticAbPx).toBe(0);
      expect(s.camera3dFovDeg).toBe(BASE_CAMERA_3D_FOV_DEG);
      expect(s.shutterVelocity).toBe(0);
    }

    const activeBeat = beatWith({
      durationFrames: 48,
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 0.72, warp: 0.7 },
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 2.4, warp: 0.75 },
    });
    // Settled middle range [10, 40] is exact identity (zero transform, zero filter).
    for (const f of [10, 10.001, 24, 39.999, 40]) {
      const s = sampleBeatTransition(activeBeat, f);
      expect(s.active).toBe(false);
      expect(s.scale).toBe(1);
      expect(s.warpStrength).toBe(0);
      expect(s.fovRad).toBe(0);
      expect(s.camera3dFovDeg).toBe(BASE_CAMERA_3D_FOV_DEG);
    }
    // Out-of-range frames stay exact identity.
    expect(sampleBeatTransition(activeBeat, -1).active).toBe(false);
    expect(sampleBeatTransition(activeBeat, 49).active).toBe(false);
  });

  it('produces strongly non-linear accelerating C¹ exponential whip curves on outgoing tail', () => {
    const diveOut = beatWith({
      durationFrames: 48,
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 2.05, warp: 0.8 },
    });

    // At outStart = 38: exact identity.
    expect(sampleBeatTransition(diveOut, 38).active).toBe(false);

    const frames = [38.5, 39, 40, 42, 44, 45, 46, 47, 48];
    const samples = frames.map((f) => sampleBeatTransition(diveOut, f));
    for (const s of samples) {
      expect(s.active).toBe(true);
      expect(s.edge).toBe('out');
      expect(s.direction).toBe('in');
      expect(s.scale).toBeGreaterThan(1);
      expect(s.warpStrength).toBeGreaterThan(0);
      expect(s.fovRad).toBeGreaterThan(0);
      expect(s.logVelocity).toBeGreaterThan(0);
      expect(s.camera3dFovDeg).toBeGreaterThan(BASE_CAMERA_3D_FOV_DEG);
      expect(s.shutterVelocity).toBeGreaterThan(0);
    }
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]!.progress).toBeGreaterThan(samples[i - 1]!.progress);
      expect(samples[i]!.scale).toBeGreaterThan(samples[i - 1]!.scale);
      expect(samples[i]!.logVelocity).toBeGreaterThan(samples[i - 1]!.logVelocity);
      expect(samples[i]!.warpStrength).toBeGreaterThan(samples[i - 1]!.warpStrength);
      expect(samples[i]!.fovRad).toBeGreaterThan(samples[i - 1]!.fovRad);
      expect(samples[i]!.chromaticAbPx).toBeGreaterThan(samples[i - 1]!.chromaticAbPx);
      expect(samples[i]!.camera3dFovDeg).toBeGreaterThan(samples[i - 1]!.camera3dFovDeg);
      expect(samples[i]!.shutterVelocity).toBeGreaterThan(samples[i - 1]!.shutterVelocity);
    }

    // Reaches exact target zoom, warp, FOV, and CA at u = 1 (cut instant).
    const atCut = samples[samples.length - 1]!;
    expect(atCut.progress).toBeCloseTo(1, 10);
    expect(atCut.scale).toBeCloseTo(2.05, 10);
    expect(atCut.warpStrength).toBeCloseTo(0.8, 10);
    expect(atCut.fovRad).toBeCloseTo(0.8 * MAX_OPTICAL_FOV_RAD, 10);
    expect(atCut.chromaticAbPx).toBeCloseTo(0.8 * 0.8 * MAX_CHROMATIC_AB_PX, 10);
    expect(atCut.camera3dFovDeg).toBeGreaterThanOrEqual(95);
    expect(atCut.camera3dFovDeg).toBeLessThanOrEqual(MAX_CAMERA_3D_FOV_DEG);

    // Strongly non-linear whip ramp: calm early (u=0.25, u=0.5), surging sharply across u=0.75..1.0.
    const q1 = sampleBeatTransition(diveOut, 40.5); // u = 0.25
    const mid = sampleBeatTransition(diveOut, 43); // u = 0.50
    const q3 = sampleBeatTransition(diveOut, 45.5); // u = 0.75
    expect(q1.warpStrength / atCut.warpStrength).toBeLessThan(0.01);
    expect(mid.warpStrength).toBeCloseTo(0.8 * whipEaseIn(0.5, WARP_WHIP_POWER, WARP_WHIP_EXP), 10);
    expect(mid.warpStrength / atCut.warpStrength).toBeLessThan(0.06);
    expect(q3.warpStrength / atCut.warpStrength).toBeGreaterThan(0.2);
    expect(q3.warpStrength / atCut.warpStrength).toBeLessThan(0.3);
    // Final quarter (u = 0.75 -> 1.0) delivers > 70% of both log-scale zoom and warp intensity!
    expect(Math.log(atCut.scale / q3.scale) / Math.log(atCut.scale)).toBeGreaterThan(0.7);
    expect((atCut.warpStrength - q3.warpStrength) / atCut.warpStrength).toBeGreaterThan(0.75);
    // Chromatic aberration is strictly gated by warpStrength² (negligible at mid, clean 1–3 px peak at cut).
    expect(mid.chromaticAbPx).toBeLessThan(0.01);

    // Pull-out tail accelerates strictly downward 1.0 -> 0.68 with negative, increasing-magnitude logVelocity.
    const pullOutA = beatWith({
      durationFrames: 48,
      outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8, zoom: 0.68, warp: 0.7 },
    });
    const pullOutB = beatWith({
      durationFrames: 48,
      outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8, zoom: 1 / 0.68, warp: 0.7 },
    });
    let prevAbsV = 0;
    for (const f of [41, 44, 47, 48]) {
      const a = sampleBeatTransition(pullOutA, f);
      const b = sampleBeatTransition(pullOutB, f);
      expect(a.scale).toBeCloseTo(b.scale, 10);
      expect(a.scale).toBeLessThan(1);
      expect(a.logVelocity).toBeLessThan(0);
      expect(Math.abs(a.logVelocity)).toBeGreaterThan(prevAbsV);
      prevAbsV = Math.abs(a.logVelocity);
    }
    expect(sampleBeatTransition(pullOutA, 48).scale).toBeCloseTo(0.68, 10);
  });

  it('produces exact mirrored decelerating C¹ exponential whip curves on incoming head', () => {
    const diveIn = beatWith({
      durationFrames: 48,
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 0.62, warp: 0.65 },
    });

    const frames = [0, 0.5, 1, 2.5, 4, 6, 8, 9.5];
    const samples = frames.map((f) => sampleBeatTransition(diveIn, f));
    expect(samples[0]!.edge).toBe('in');
    expect(samples[0]!.progress).toBe(0);
    expect(samples[0]!.scale).toBeCloseTo(0.62, 10);
    expect(samples[0]!.warpStrength).toBeCloseTo(0.65, 10);
    expect(samples[0]!.logVelocity).toBeGreaterThan(0);

    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]!.scale).toBeGreaterThan(samples[i - 1]!.scale);
      expect(samples[i]!.scale).toBeLessThan(1);
      expect(samples[i]!.logVelocity).toBeLessThan(samples[i - 1]!.logVelocity);
      expect(samples[i]!.warpStrength).toBeLessThan(samples[i - 1]!.warpStrength);
      expect(samples[i]!.fovRad).toBeLessThan(samples[i - 1]!.fovRad);
      expect(samples[i]!.camera3dFovDeg).toBeLessThan(samples[i - 1]!.camera3dFovDeg);
      expect(samples[i]!.shutterVelocity).toBeLessThan(samples[i - 1]!.shutterVelocity);
    }
    // Explosive launch off the cut: first quarter (u = 0 -> 0.25) covers > 70% of log-zoom and releases > 75% of warp.
    const q1 = sampleBeatTransition(diveIn, 2.5); // u = 0.25
    const mid = sampleBeatTransition(diveIn, 5); // u = 0.50
    const q3 = sampleBeatTransition(diveIn, 7.5); // u = 0.75
    expect(Math.log(q1.scale / samples[0]!.scale) / Math.log(1 / samples[0]!.scale)).toBeGreaterThan(0.7);
    expect(q1.warpStrength / samples[0]!.warpStrength).toBeLessThan(0.25);
    expect(mid.warpStrength).toBeCloseTo(0.65 * whipEaseIn(0.5, WARP_WHIP_POWER, WARP_WHIP_EXP), 10);
    expect(mid.warpStrength / samples[0]!.warpStrength).toBeLessThan(0.06);
    expect(q3.warpStrength / samples[0]!.warpStrength).toBeLessThan(0.01);
    expect(sampleBeatTransition(diveIn, 10).active).toBe(false);

    // Pull-out head starts zoomed in (1.95x) and decelerates monotonically down to 1.0 with shrinking |logVelocity|.
    const pullIn = beatWith({
      durationFrames: 48,
      inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 10, zoom: 1.95, warp: 0.65 },
    });
    expect(sampleBeatTransition(pullIn, 0).scale).toBeCloseTo(1.95, 10);
    expect(sampleBeatTransition(pullIn, 0).logVelocity).toBeLessThan(0);
    for (let i = 1; i < frames.length; i++) {
      const prev = sampleBeatTransition(pullIn, frames[i - 1]!);
      const curr = sampleBeatTransition(pullIn, frames[i]!);
      expect(curr.scale).toBeLessThan(prev.scale);
      expect(curr.scale).toBeGreaterThan(1);
      expect(Math.abs(curr.logVelocity)).toBeLessThan(Math.abs(prev.logVelocity));
    }
  });

  it('matches C¹ log-scale velocity across the cut for both dive-in and pull-out directions', () => {
    const eps = 1e-4;
    const pairs: [BeatTransition, BeatTransition, number][] = [
      // Dive In: 12f out (2.05×) -> 8f in (1.62×)
      [
        { kind: 'lens-warp', direction: 'in', durationFrames: 12, zoom: 2.05, warp: 0.65 },
        { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 1.62, warp: 0.65 },
        1,
      ],
      // Pull Out: 8f out (1.55×) -> 12f in (1.95×)
      [
        { kind: 'lens-warp', direction: 'out', durationFrames: 8, zoom: 1.55, warp: 0.6 },
        { kind: 'lens-warp', direction: 'out', durationFrames: 12, zoom: 1.95, warp: 0.6 },
        -1,
      ],
    ];

    for (const [outTr, inTr, sign] of pairs) {
      const outgoing = beatWith({ durationFrames: 48, outTransition: outTr });
      const incoming = beatWith({ durationFrames: 48, inTransition: inTr });

      const exitSlope =
        (Math.log(sampleBeatTransition(outgoing, 48).scale) - Math.log(sampleBeatTransition(outgoing, 48 - eps).scale)) /
        eps;
      const entrySlope =
        (Math.log(sampleBeatTransition(incoming, eps).scale) - Math.log(sampleBeatTransition(incoming, 0).scale)) / eps;

      expect(Math.sign(exitSlope)).toBe(sign);
      expect(Math.sign(entrySlope)).toBe(sign);
      expect(exitSlope).toBeCloseTo(sampleBeatTransition(outgoing, 48).logVelocity, 3);
      expect(entrySlope).toBeCloseTo(sampleBeatTransition(incoming, 0).logVelocity, 3);
      expect(transitionCutLogVelocity(outTr, 'out')).toBeCloseTo(exitSlope, 3);
      expect(transitionCutLogVelocity(inTr, 'in')).toBeCloseTo(entrySlope, 3);
      expect(Math.abs(exitSlope / entrySlope - 1)).toBeLessThan(0.02);
    }
  });

  it('satisfies exact C¹ whip curve calculus, endpoints, rest tangency, and mirror identities', () => {
    // Exact endpoints and C¹ zero-velocity tangency at rest (u = 0).
    expect(whipEaseIn(0, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBe(0);
    expect(whipEaseIn(1, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBe(1);
    expect(whipEaseOut(0, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBe(0);
    expect(whipEaseOut(1, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBe(1);
    expect(whipEaseInDerivative(0, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBe(0);
    expect(whipEaseInDerivative(1, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBeCloseTo(SCALE_WHIP_CUT_SLOPE, 12);
    expect(whipEaseInDerivative(0, WARP_WHIP_POWER, WARP_WHIP_EXP)).toBe(0);
    expect(whipEaseInDerivative(1, WARP_WHIP_POWER, WARP_WHIP_EXP)).toBeCloseTo(WARP_WHIP_CUT_SLOPE, 12);

    // Analytical derivative matches central finite differences across (0, 1).
    const h = 1e-5;
    for (const u of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const fdScale =
        (whipEaseIn(u + h, SCALE_WHIP_POWER, SCALE_WHIP_EXP) - whipEaseIn(u - h, SCALE_WHIP_POWER, SCALE_WHIP_EXP)) /
        (2 * h);
      expect(whipEaseInDerivative(u, SCALE_WHIP_POWER, SCALE_WHIP_EXP)).toBeCloseTo(fdScale, 6);

      const fdWarp =
        (whipEaseIn(u + h, WARP_WHIP_POWER, WARP_WHIP_EXP) - whipEaseIn(u - h, WARP_WHIP_POWER, WARP_WHIP_EXP)) /
        (2 * h);
      expect(whipEaseInDerivative(u, WARP_WHIP_POWER, WARP_WHIP_EXP)).toBeCloseTo(fdWarp, 6);

      // Exact mirror identities between outTransition and inTransition envelopes.
      expect(transitionScaleEase('in', u)).toBeCloseTo(1 - transitionScaleEase('out', 1 - u), 12);
      expect(transitionWarpEnvelope('in', u)).toBeCloseTo(transitionWarpEnvelope('out', 1 - u), 12);
      // Warp envelope hugs the cut tighter than scale envelope across every interior point.
      expect(transitionWarpEnvelope('out', u)).toBeLessThan(transitionScaleEase('out', u));
    }
  });

  it('preserves reciprocal and time-reversal symmetry between "in" and "out" directions', () => {
    const dur = 10;
    const zoom = 2.05;
    const warp = 0.72;

    const outIn = beatWith({ durationFrames: 40, outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: dur, zoom, warp } });
    const outOut = beatWith({ durationFrames: 40, outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: dur, zoom, warp } });
    const inIn = beatWith({ durationFrames: 40, inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: dur, zoom, warp } });
    const inOut = beatWith({ durationFrames: 40, inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: dur, zoom, warp } });

    for (const step of [1, 3, 5, 7, 9]) {
      const sOutIn = sampleBeatTransition(outIn, 30 + step);
      const sOutOut = sampleBeatTransition(outOut, 30 + step);
      expect(sOutIn.scale * sOutOut.scale).toBeCloseTo(1, 10);
      expect(sOutIn.warpStrength).toBeCloseTo(sOutOut.warpStrength, 10);
      expect(sOutIn.logVelocity).toBeCloseTo(-sOutOut.logVelocity, 10);

      const sInIn = sampleBeatTransition(inIn, step);
      const sInOut = sampleBeatTransition(inOut, step);
      expect(sInIn.scale * sInOut.scale).toBeCloseTo(1, 10);
      expect(sInIn.warpStrength).toBeCloseTo(sInOut.warpStrength, 10);

      // Exact time-reversal symmetry for BOTH scale AND warp/FOV/CA/camera3dFovDeg!
      const sInOutRev = sampleBeatTransition(inOut, dur - step);
      const sInInRev = sampleBeatTransition(inIn, dur - step);
      expect(sOutIn.scale).toBeCloseTo(sInOutRev.scale, 10);
      expect(sOutOut.scale).toBeCloseTo(sInInRev.scale, 10);
      expect(sOutIn.warpStrength).toBeCloseTo(sInOutRev.warpStrength, 10);
      expect(sOutIn.fovRad).toBeCloseTo(sInOutRev.fovRad, 10);
      expect(sOutIn.camera3dFovDeg).toBeCloseTo(sInOutRev.camera3dFovDeg, 10);
    }

    const defOutIn = sampleBeatTransition(
      beatWith({ durationFrames: 40, outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8 } }),
      40,
    );
    const defInOut = sampleBeatTransition(
      beatWith({ durationFrames: 40, inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8 } }),
      0,
    );
    expect(defOutIn.scale).toBeCloseTo(DEFAULT_DIVE_ZOOM, 10);
    expect(defInOut.scale).toBeCloseTo(DEFAULT_DIVE_ZOOM, 10);
    expect(defOutIn.warpStrength).toBeCloseTo(DEFAULT_TRANSITION_WARP, 10);

    const defInIn = sampleBeatTransition(
      beatWith({ durationFrames: 40, inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8 } }),
      0,
    );
    const defOutOut = sampleBeatTransition(
      beatWith({ durationFrames: 40, outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8 } }),
      40,
    );
    expect(defInIn.scale).toBeCloseTo(1 / DEFAULT_STUDIO_ZOOM, 10);
    expect(defOutOut.scale).toBeCloseTo(1 / DEFAULT_STUDIO_ZOOM, 10);
  });

  it('distinguishes velocity vs lens-warp vs none cleanly', () => {
    const velocity = beatWith({
      durationFrames: 40,
      outTransition: { kind: 'velocity', direction: 'in', durationFrames: 8, zoom: 2.2, warp: 0.85 },
    });
    const lensWarp = beatWith({
      durationFrames: 40,
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 2.2, warp: 0.85 },
    });
    const none = beatWith({
      durationFrames: 40,
      outTransition: { kind: 'none', direction: 'in', durationFrames: 8, zoom: 2.2, warp: 0.85 },
    });

    const sv = sampleBeatTransition(velocity, 36);
    const sl = sampleBeatTransition(lensWarp, 36);
    const sn = sampleBeatTransition(none, 36);

    expect(sv.active).toBe(true);
    expect(sl.active).toBe(true);
    expect(sn.active).toBe(false);

    // Same scale curve, but velocity suppresses optical warp, FOV, CA, and keeps 3D camera at telephoto 24°.
    expect(sv.scale).toBeCloseTo(sl.scale, 10);
    expect(sv.warpStrength).toBe(0);
    expect(sv.fovRad).toBe(0);
    expect(sv.chromaticAbPx).toBe(0);
    expect(sv.camera3dFovDeg).toBe(BASE_CAMERA_3D_FOV_DEG);
    expect(sl.warpStrength).toBeGreaterThan(0);
    expect(sl.fovRad).toBeGreaterThan(0);
    expect(sl.camera3dFovDeg).toBeGreaterThan(BASE_CAMERA_3D_FOV_DEG);

    expect(transitionHasEffect({ kind: 'velocity', direction: 'in', durationFrames: 8, zoom: 1 }, 'out')).toBe(false);
    expect(transitionHasEffect({ kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 1, warp: 0.6 }, 'out')).toBe(true);
  });

  it('splits overlapping head and tail transitions proportionally on very short beats', () => {
    const shortBeat = beatWith({
      durationFrames: 10,
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 0.75 },
      outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 8, zoom: 0.75 },
    });
    expect(effectiveTransitionDurations(shortBeat, 10)).toEqual({ inDur: 5, outDur: 5 });
    expect(sampleBeatTransition(shortBeat, 2).direction).toBe('in');
    expect(sampleBeatTransition(shortBeat, 5).active).toBe(false);
    expect(sampleBeatTransition(shortBeat, 8).direction).toBe('out');
  });
});

describe('aspect-corrected inverse-FOV Optics Compensation & shutter chords', () => {
  it('has exact unit derivative (1.0) at center with zero drift and exact reciprocal in/out symmetry', () => {
    const fovRad = 0.75 * MAX_OPTICAL_FOV_RAD;
    const eps = 1e-4;
    // Derivative at r=0 is exactly 1.0 for both Reverse Lens Distortion ('in') and Barrel Pull-Out ('out').
    const rInEps = eps * opticalRadialRatio(eps, fovRad, 'in');
    const rOutEps = eps * opticalRadialRatio(eps, fovRad, 'out');
    expect(rInEps / eps).toBeCloseTo(1, 6);
    expect(rOutEps / eps).toBeCloseTo(1, 6);

    // Reciprocal symmetry & strict radial monotonicity across r ∈ (0, 1.2].
    let prevIn = 0;
    let prevOut = 0;
    for (const r of [0.1, 0.25, 0.5, 0.75, 1.0, 1.2]) {
      const ratioIn = opticalRadialRatio(r, fovRad, 'in');
      const ratioOut = opticalRadialRatio(r, fovRad, 'out');
      expect(ratioIn).toBeLessThan(1);
      expect(ratioOut).toBeGreaterThan(1);
      expect(ratioIn * ratioOut).toBeCloseTo(1, 10);
      expect(r * ratioIn).toBeGreaterThan(prevIn);
      expect(r * ratioOut).toBeGreaterThan(prevOut);
      prevIn = r * ratioIn;
      prevOut = r * ratioOut;
    }

    // Exact zero drift at focus point.
    const center = sampleOpticalUv(0.42, 0.63, 1920, 1080, {
      scale: 2.05,
      fovRad,
      direction: 'in',
      focusX: 0.42,
      focusY: 0.63,
    });
    expect(center.u).toBeCloseTo(0.42, 12);
    expect(center.v).toBeCloseTo(0.63, 12);
  });

  it('is 100% circularly isotropic across 16x9, 9x16, and 4x5 formats', () => {
    const formats = [
      [1920, 1080],
      [1080, 1920],
      [1080, 1350],
    ] as const;
    const fovRad = 0.7 * MAX_OPTICAL_FOV_RAD;

    for (const [w, h] of formats) {
      const R = 320; // identical Euclidean pixel radius along X, Y, and 45° diagonal
      const angles = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI];
      const mappedRadii = angles.map((a) => {
        const u = 0.5 + (R * Math.cos(a)) / w;
        const v = 0.5 + (R * Math.sin(a)) / h;
        const dst = sampleOpticalUv(u, v, w, h, {
          scale: 1.5,
          fovRad,
          direction: 'in',
          focusX: 0.5,
          focusY: 0.5,
        });
        return Math.hypot((dst.u - 0.5) * w, (dst.v - 0.5) * h);
      });
      for (const rad of mappedRadii) {
        expect(rad).toBeCloseTo(mappedRadii[0]!, 8);
      }
    }
  });

  it('computes exact analytical 180° shutter chords for interior and cut-boundary frames', () => {
    const incoming = beatWith({
      durationFrames: 48,
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 1.62, warp: 0.65 },
    });

    // Cut boundary frame 0 mirrors interior half-chord symmetrically around center.
    const cutChord = sampleOpticalShutterChord(incoming, 0, 48, 180);
    expect(cutChord.active).toBe(true);
    expect(Math.sqrt(cutChord.start.scale * cutChord.end.scale)).toBeCloseTo(cutChord.center.scale, 6);
    expect((cutChord.start.fovRad + cutChord.end.fovRad) / 2).toBeCloseTo(cutChord.center.fovRad, 6);
    expect(cutChord.end.scale).toBeGreaterThan(cutChord.start.scale);

    // Interior frame 2 samples exact [1.75, 2.25].
    const midChord = sampleOpticalShutterChord(incoming, 2, 48, 180);
    expect(midChord.start.scale).toBeCloseTo(sampleBeatTransition(incoming, 1.75).scale, 10);
    expect(midChord.end.scale).toBeCloseTo(sampleBeatTransition(incoming, 2.25).scale, 10);

    // Zero shutter collapses chord to exact center.
    const zeroShutter = sampleOpticalShutterChord(incoming, 2, 48, 0);
    expect(zeroShutter.start.scale).toBeCloseTo(zeroShutter.center.scale, 10);
    expect(zeroShutter.end.scale).toBeCloseTo(zeroShutter.center.scale, 10);
  });

  it('mirrors out-of-bounds UVs seamlessly without flipping interior coordinates', () => {
    expect(mirrorUv(0)).toBeCloseTo(0, 10);
    expect(mirrorUv(0.25)).toBeCloseTo(0.25, 10);
    expect(mirrorUv(0.75)).toBeCloseTo(0.75, 10);
    expect(mirrorUv(1)).toBeCloseTo(1, 10);
    expect(mirrorUv(-0.15)).toBeCloseTo(0.15, 10);
    expect(mirrorUv(1.15)).toBeCloseTo(0.85, 10);
    expect(mirrorUv(-0.4)).toBeCloseTo(0.4, 10);
    expect(mirrorUv(1.4)).toBeCloseTo(0.6, 10);
  });
});

describe('panY match-cut travel', () => {
  const panOut: BeatTransition = { kind: 'velocity', direction: 'in', durationFrames: 12, zoom: 1, panY: -0.25 };

  it('is an effect on its own, with no zoom', () => {
    expect(transitionHasEffect(panOut, 'out')).toBe(true);
    expect(transitionHasEffect({ ...panOut, panY: 0 }, 'out')).toBe(false);
    expect(transitionHasEffect({ ...panOut, kind: 'none' }, 'out')).toBe(false);
  });

  it('accelerates into the cut on the out edge and settles from it on the in edge', () => {
    const outBeat = { durationFrames: 52, outTransition: panOut };
    expect(sampleBeatTransition(outBeat, 40).offsetY).toBe(0);
    expect(sampleBeatTransition(outBeat, 46).offsetY).toBeCloseTo(-0.25 * whipEaseIn(0.5, SCALE_WHIP_POWER, SCALE_WHIP_EXP), 10);
    expect(sampleBeatTransition(outBeat, 52).offsetY).toBeCloseTo(-0.25, 10);
    expect(sampleBeatTransition(outBeat, 46).scale).toBe(1);

    const inBeat = { durationFrames: 100, inTransition: { ...panOut, panY: 0.5, durationFrames: 24 } };
    expect(sampleBeatTransition(inBeat, 0).offsetY).toBeCloseTo(0.5, 10);
    expect(sampleBeatTransition(inBeat, 12).offsetY).toBeCloseTo(0.5 * whipEaseIn(0.5, SCALE_WHIP_POWER, SCALE_WHIP_EXP), 10);
    expect(sampleBeatTransition(inBeat, 30).active).toBe(false);
  });

  it('matches cut speed when |panY| / durationFrames is equal on both edges', () => {
    const outBeat = { durationFrames: 52, outTransition: panOut };
    const inBeat = { durationFrames: 100, inTransition: { ...panOut, panY: 0.5, durationFrames: 24 } };
    const eps = 1e-4;
    const outSpeed = (sampleBeatTransition(outBeat, 52).offsetY - sampleBeatTransition(outBeat, 52 - eps).offsetY) / eps;
    const inSpeed = (sampleBeatTransition(inBeat, eps).offsetY - sampleBeatTransition(inBeat, 0).offsetY) / eps;
    expect(outSpeed).toBeCloseTo((SCALE_WHIP_CUT_SLOPE * -0.25) / 12, 3);
    expect(inSpeed).toBeCloseTo(outSpeed, 3);
  });
});
