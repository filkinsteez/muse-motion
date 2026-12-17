import { clamp } from '../../engine/easing';
import type { Beat, BeatTransition, TransitionDirection } from '../../engine/schema';

/** Default dive-in peak zoom (matched C¹ to DEFAULT_STUDIO_ZOOM over 12f out ↔ 8f in). */
export const DEFAULT_DIVE_ZOOM = 2.05;
/** Default studio entry/exit zoom magnitude (matched C¹ to DEFAULT_DIVE_ZOOM over 8f in ↔ 12f out). */
export const DEFAULT_STUDIO_ZOOM = 1.62;
/** Default Optics Compensation radial warp intensity when kind === 'lens-warp' and warp is omitted. */
export const DEFAULT_TRANSITION_WARP = 0.65;
export const DEFAULT_TRANSITION_FOCUS = 0.5;

/**
 * C¹-smooth exponential whip easing parameters (`f(u) = u^p · exp(k · (u - 1))` on u ∈ [0, 1]).
 * - Exact endpoints: `f(0) = 0`, `f(1) = 1`, and exact C¹ zero-velocity tangency at rest (`f'(0) = 0` for `p >= 2`).
 * - Exact analytical cut slope: `f'(1) = p + k`, giving closed-form C¹ velocity matching across Beat A → Beat B
 *   (`exit slope = (p + k)·ln(M_out)/D_out`, `entry slope = (p + k)·ln(M_in)/D_in`).
 * - Strictly convex (`f''(u) > 0` everywhere on [0, 1]): outgoing tails accelerate exponentially into the cut,
 *   while incoming heads apply the exact mirror `1 - f(1 - u)` to launch out of the cut and settle with a silky tail.
 */
export const SCALE_WHIP_POWER = 2;
export const SCALE_WHIP_EXP = 3.0;
/** Analytical normalized cut slope f'(1) = p + k for log-scale zoom (5.0 — studio whip-zoom feel). */
export const SCALE_WHIP_CUT_SLOPE = SCALE_WHIP_POWER + SCALE_WHIP_EXP;

export const WARP_WHIP_POWER = 2;
export const WARP_WHIP_EXP = 3.5;
/** Analytical normalized cut slope g'(1) = p + k for optical radial warp (5.5 — tighter peak surge into the cut). */
export const WARP_WHIP_CUT_SLOPE = WARP_WHIP_POWER + WARP_WHIP_EXP;

/**
 * C¹-smooth exponential whip ease-in curve on u ∈ [0, 1]: `u^p · exp(k · (u - 1))`.
 * Stays calm near rest (`f(0) = 0`, `f'(0) = 0`) and accelerates exponentially into `f(1) = 1` with cut slope `p + k`.
 */
export function whipEaseIn(u: number, power: number, exp: number): number {
  const t = clamp(u, 0, 1);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(t, power) * Math.exp(exp * (t - 1));
}

/** Exact analytical derivative d/du of `whipEaseIn(u, power, exp)` on u ∈ [0, 1]. */
export function whipEaseInDerivative(u: number, power: number, exp: number): number {
  const t = clamp(u, 0, 1);
  if (t <= 0) return power > 1 ? 0 : power === 1 ? Math.exp(-exp) : 0;
  return Math.pow(t, power - 1) * (power + exp * t) * Math.exp(exp * (t - 1));
}

/**
 * Exact mirrored C¹-smooth exponential whip ease-out curve on u ∈ [0, 1]: `1 - whipEaseIn(1 - u, power, exp)`.
 * Launches off `u = 0` at exact matching slope `p + k` and settles into `1` with zero terminal velocity.
 */
export function whipEaseOut(u: number, power: number, exp: number): number {
  return 1 - whipEaseIn(1 - clamp(u, 0, 1), power, exp);
}

/**
 * Directional log-scale progress envelope in [0, 1]:
 * - `'out'` (outgoing beat tail approaching cut): `whipEaseIn` accelerates exponentially from `0 → 1`.
 * - `'in'` (incoming beat head leaving cut): `whipEaseOut` decelerates exponentially from `0 → 1`
 *   (so remaining distance to `1.0×` rest is `1 - whipEaseOut(u) = whipEaseIn(1 - u)`).
 */
export function transitionScaleEase(phase: TransitionPhase, u: number): number {
  switch (phase) {
    case 'out':
      return whipEaseIn(u, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
    case 'in':
      return whipEaseOut(u, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

/**
 * Directional optical warp intensity envelope in [0, 1]:
 * - `'out'` (ramping into cut): stays calm/crisp early and surges steeply across `u = 0.7..1.0` to `1.0` on the cut.
 * - `'in'` (ramping out of cut): peaks at `1.0` right on the cut and releases rapidly into a silky `0.0` settle tail.
 */
export function transitionWarpEnvelope(phase: TransitionPhase, u: number): number {
  const t = clamp(u, 0, 1);
  switch (phase) {
    case 'out':
      return whipEaseIn(t, WARP_WHIP_POWER, WARP_WHIP_EXP);
    case 'in':
      return whipEaseIn(1 - t, WARP_WHIP_POWER, WARP_WHIP_EXP);
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

/** Resting telephoto FOV (deg) for Phone3D studio camera. */
export const BASE_CAMERA_3D_FOV_DEG = 24;
/** Peak wide-angle macro FOV (deg) during full-strength Phone3D lens-warp dive. */
export const MAX_CAMERA_3D_FOV_DEG = 105;

/** Peak inverse-FOV Optics Compensation lens angle at warpStrength = 1.0 (degrees / radians). */
export const MAX_OPTICAL_FOV_DEG = 126;
export const MAX_OPTICAL_FOV_RAD = (MAX_OPTICAL_FOV_DEG * Math.PI) / 180;
/** Gentle conformal stereographic blend so UI pills curve cleanly without oval shear while preserving exact r'(0) = 1. */
export const STEREOGRAPHIC_BLEND = 0.25;

/** Corner spectral lateral chromatic aberration peak at warpStrength = 1.0 (reference 1920×1080 diagonal pixels). */
export const MAX_CHROMATIC_AB_PX = 3.0;
/** Reference half-diagonal in pixels (1920×1080) for resolution-independent spectral CA scaling. */
export const REFERENCE_HALF_DIAG_PX = 0.5 * Math.hypot(1920, 1080);

/**
 * Complementary curvilinear warp share applied by `opticalWarp` on top of `Phone3D`'s true 3D wide-FOV
 * rectilinear dolly so titanium rails bend subtly like wide cine glass without over-compressing UI text.
 */
export const COMPLEMENTARY_PHONE3D_WARP_FACTOR = 0.55;

const MAX_CLAMPED_FOV_RAD = MAX_OPTICAL_FOV_RAD * 1.15;

export type TransitionPhase = 'in' | 'out';

export interface BeatTransitionSample {
  active: boolean;
  edge: TransitionPhase | null;
  progress: number;
  scale: number;
  warpStrength: number;
  fovRad: number;
  direction: TransitionDirection;
  focusX: number;
  focusY: number;
  /** Signed instantaneous log-scale rate d(ln scale)/d(frame): positive when zooming in, negative when pulling out. */
  logVelocity: number;
  /** Corner spectral lateral chromatic aberration in reference 1080p pixels (gated by warpStrength²). */
  chromaticAbPx: number;
  /** Target Phone3D PerspectiveCamera vertical FOV in degrees (24° telephoto → 95°–105° macro wide). */
  camera3dFovDeg: number;
  /** Dimensionless radial corner excursion rate across a 180° shutter (0 when settled). */
  shutterVelocity: number;
  /** Vertical offset as a fraction of frame height (negative = up), from `panY`. */
  offsetY: number;
}

export interface OpticalWarpParams {
  scale: number;
  fovRad: number;
  direction: TransitionDirection;
  focusX: number;
  focusY: number;
}

export interface OpticalUv {
  u: number;
  v: number;
}

export interface OpticalShutterChord {
  center: BeatTransitionSample;
  start: OpticalWarpParams;
  end: OpticalWarpParams;
  active: boolean;
}

const INACTIVE_SAMPLE: BeatTransitionSample = {
  active: false,
  edge: null,
  progress: 0,
  scale: 1,
  warpStrength: 0,
  fovRad: 0,
  direction: 'in',
  focusX: DEFAULT_TRANSITION_FOCUS,
  focusY: DEFAULT_TRANSITION_FOCUS,
  logVelocity: 0,
  chromaticAbPx: 0,
  camera3dFovDeg: BASE_CAMERA_3D_FOV_DEG,
  shutterVelocity: 0,
  offsetY: 0,
};

/**
 * Resolves the zoom magnitude M >= 1 for a transition phase.
 * Accepts both > 1 factors (e.g. 2.05 for dive-in exit or 1.62 for studio entry) and < 1 reciprocals
 * (e.g. 0.62 for dive-in entry or 0.65 for pull-out exit) without ever inverting motion direction.
 */
export function resolveTransitionZoomMagnitude(transition: BeatTransition, phase: TransitionPhase): number {
  if (transition.zoom !== undefined && Number.isFinite(transition.zoom) && transition.zoom > 0) {
    return transition.zoom >= 1 ? transition.zoom : 1 / transition.zoom;
  }
  switch (phase) {
    case 'out':
      switch (transition.direction) {
        case 'in':
          return DEFAULT_DIVE_ZOOM;
        case 'out':
          return DEFAULT_STUDIO_ZOOM;
        default: {
          const unhandled: never = transition.direction;
          throw new Error(`Unknown transition direction: ${String(unhandled)}`);
        }
      }
    case 'in':
      switch (transition.direction) {
        case 'in':
          return DEFAULT_STUDIO_ZOOM;
        case 'out':
          return DEFAULT_DIVE_ZOOM;
        default: {
          const unhandled: never = transition.direction;
          throw new Error(`Unknown transition direction: ${String(unhandled)}`);
        }
      }
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

/** Resolves effective warp amplitude in [0, 1] (always 0 for 'none' and 'velocity'). */
export function resolveTransitionWarp(transition: BeatTransition): number {
  switch (transition.kind) {
    case 'none':
    case 'velocity':
      return 0;
    case 'lens-warp':
      return clamp(transition.warp ?? DEFAULT_TRANSITION_WARP, 0, 1);
    default: {
      const unhandled: never = transition.kind;
      throw new Error(`Unknown transition kind: ${String(unhandled)}`);
    }
  }
}

/** Resolves the vertical travel at the cut as a fraction of frame height (always 0 for 'none'). */
export function resolveTransitionPan(transition: BeatTransition): number {
  switch (transition.kind) {
    case 'none':
      return 0;
    case 'velocity':
    case 'lens-warp':
      return clamp(transition.panY ?? 0, -1, 1);
    default: {
      const unhandled: never = transition.kind;
      throw new Error(`Unknown transition kind: ${String(unhandled)}`);
    }
  }
}

/** True when the transition produces non-identity scale, pan, or optical warp over at least one frame. */
export function transitionHasEffect(transition: BeatTransition | undefined, phase: TransitionPhase): boolean {
  if (!transition || transition.durationFrames <= 0) return false;
  const pans = Math.abs(resolveTransitionPan(transition)) > 1e-6;
  switch (transition.kind) {
    case 'none':
      return false;
    case 'velocity':
      return pans || Math.abs(resolveTransitionZoomMagnitude(transition, phase) - 1) > 1e-6;
    case 'lens-warp':
      return (
        pans ||
        Math.abs(resolveTransitionZoomMagnitude(transition, phase) - 1) > 1e-6 ||
        resolveTransitionWarp(transition) > 1e-6
      );
    default: {
      const unhandled: never = transition.kind;
      throw new Error(`Unknown transition kind: ${String(unhandled)}`);
    }
  }
}

/** Analytical signed log-scale velocity d(ln scale)/d(frame) right at the cut boundary (u=1 for out, u=0 for in). */
export function transitionCutLogVelocity(transition: BeatTransition, phase: TransitionPhase): number {
  if (!transitionHasEffect(transition, phase) || transition.durationFrames <= 0) return 0;
  const zoomMag = resolveTransitionZoomMagnitude(transition, phase);
  const mag = (SCALE_WHIP_CUT_SLOPE * Math.log(zoomMag)) / transition.durationFrames;
  switch (transition.direction) {
    case 'in':
      return mag;
    case 'out':
      return -mag;
    default: {
      const unhandled: never = transition.direction;
      throw new Error(`Unknown transition direction: ${String(unhandled)}`);
    }
  }
}

/** Computes effective (non-overlapping) head and tail transition durations inside `durationFrames`. */
export function effectiveTransitionDurations(
  beat: Pick<Beat, 'inTransition' | 'outTransition'>,
  durationFrames: number,
): { inDur: number; outDur: number } {
  if (durationFrames <= 0) return { inDur: 0, outDur: 0 };
  const rawIn = transitionHasEffect(beat.inTransition, 'in') ? Math.min(durationFrames, beat.inTransition!.durationFrames) : 0;
  const rawOut = transitionHasEffect(beat.outTransition, 'out') ? Math.min(durationFrames, beat.outTransition!.durationFrames) : 0;
  const total = rawIn + rawOut;
  if (total <= durationFrames || total <= 0) return { inDur: rawIn, outDur: rawOut };
  const ratio = durationFrames / total;
  return { inDur: rawIn * ratio, outDur: rawOut * ratio };
}

function sampleTransitionPhase(
  transition: BeatTransition,
  phase: TransitionPhase,
  u: number,
  effectiveDuration: number,
): BeatTransitionSample {
  const zoomMag = resolveTransitionZoomMagnitude(transition, phase);
  const warpBase = resolveTransitionWarp(transition);
  const focusX = clamp(transition.focusX ?? DEFAULT_TRANSITION_FOCUS, 0, 1);
  const focusY = clamp(transition.focusY ?? DEFAULT_TRANSITION_FOCUS, 0, 1);
  const lnZoom = Math.log(zoomMag);
  const pan = resolveTransitionPan(transition);

  let scale: number;
  let offsetY: number;
  let warpEnvelope: number;
  let logSpeedMag: number;
  let warpRate: number;

  switch (phase) {
    case 'out': {
      const e = whipEaseIn(u, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
      offsetY = pan * e;
      switch (transition.direction) {
        case 'in':
          scale = Math.pow(zoomMag, e);
          break;
        case 'out':
          scale = Math.pow(1 / zoomMag, e);
          break;
        default: {
          const unhandled: never = transition.direction;
          throw new Error(`Unknown transition direction: ${String(unhandled)}`);
        }
      }
      warpEnvelope = warpBase > 0 ? whipEaseIn(u, WARP_WHIP_POWER, WARP_WHIP_EXP) : 0;
      logSpeedMag =
        (Math.abs(lnZoom) / effectiveDuration) * whipEaseInDerivative(u, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
      warpRate =
        warpBase > 0
          ? (warpBase / effectiveDuration) * whipEaseInDerivative(u, WARP_WHIP_POWER, WARP_WHIP_EXP)
          : 0;
      break;
    }
    case 'in': {
      const invU = 1 - u;
      const rem = whipEaseIn(invU, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
      offsetY = pan * rem;
      switch (transition.direction) {
        case 'in':
          scale = Math.pow(1 / zoomMag, rem);
          break;
        case 'out':
          scale = Math.pow(zoomMag, rem);
          break;
        default: {
          const unhandled: never = transition.direction;
          throw new Error(`Unknown transition direction: ${String(unhandled)}`);
        }
      }
      warpEnvelope = warpBase > 0 ? whipEaseIn(invU, WARP_WHIP_POWER, WARP_WHIP_EXP) : 0;
      logSpeedMag =
        (Math.abs(lnZoom) / effectiveDuration) * whipEaseInDerivative(invU, SCALE_WHIP_POWER, SCALE_WHIP_EXP);
      warpRate =
        warpBase > 0
          ? (warpBase / effectiveDuration) * whipEaseInDerivative(invU, WARP_WHIP_POWER, WARP_WHIP_EXP)
          : 0;
      break;
    }
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }

  let dirSign: number;
  switch (transition.direction) {
    case 'in':
      dirSign = 1;
      break;
    case 'out':
      dirSign = -1;
      break;
    default: {
      const unhandled: never = transition.direction;
      throw new Error(`Unknown transition direction: ${String(unhandled)}`);
    }
  }

  const warpStrength = warpBase * warpEnvelope;
  const logVelocity = logSpeedMag > 1e-12 ? dirSign * logSpeedMag : 0;
  const shutterVelocity = (logSpeedMag + warpRate * 0.35) * 0.5;
  const fovRad = warpStrength * MAX_OPTICAL_FOV_RAD;
  const chromaticAbPx = warpStrength * warpStrength * MAX_CHROMATIC_AB_PX;
  // Saturating warpBase curve preserves the directional exponential whip envelope while hitting 95°–105° macro wide FOV at default-to-high warp.
  const maxFovDelta =
    warpBase > 0
      ? (MAX_CAMERA_3D_FOV_DEG - BASE_CAMERA_3D_FOV_DEG) * ((1.25 * warpBase) / (0.25 + warpBase))
      : 0;
  const camera3dFovDeg = BASE_CAMERA_3D_FOV_DEG + maxFovDelta * warpEnvelope;

  const isIdentity =
    Math.abs(scale - 1) < 1e-9 && Math.abs(offsetY) < 1e-9 && warpStrength < 1e-9 && shutterVelocity < 1e-9;
  if (isIdentity) return INACTIVE_SAMPLE;

  return {
    active: true,
    edge: phase,
    progress: u,
    scale,
    warpStrength,
    fovRad,
    direction: transition.direction,
    focusX,
    focusY,
    logVelocity,
    chromaticAbPx,
    camera3dFovDeg,
    shutterVelocity,
    offsetY,
  };
}

/**
 * Pure, continuous, fractional-frame transition sampler for any beat.
 * Outside active transition windows, returns exact identity (`active: false`, `scale: 1`, `warpStrength: 0`,
 * `fovRad: 0`, `camera3dFovDeg: 24`) so settled frames remain 100% pixel-identical with zero filter or transform overhead.
 */
export function sampleBeatTransition(
  beat: Pick<Beat, 'inTransition' | 'outTransition' | 'durationFrames'>,
  frame: number,
  durationFrames: number = beat.durationFrames,
): BeatTransitionSample {
  if (!Number.isFinite(frame) || durationFrames <= 0 || frame < 0 || frame > durationFrames) {
    return INACTIVE_SAMPLE;
  }

  const { inDur, outDur } = effectiveTransitionDurations(beat, durationFrames);

  if (inDur > 0 && beat.inTransition && frame < inDur) {
    const u = clamp(frame / inDur, 0, 1);
    return sampleTransitionPhase(beat.inTransition, 'in', u, inDur);
  }

  const outStart = durationFrames - outDur;
  if (outDur > 0 && beat.outTransition && frame > outStart) {
    const u = clamp((frame - outStart) / outDur, 0, 1);
    return sampleTransitionPhase(beat.outTransition, 'out', u, outDur);
  }

  return INACTIVE_SAMPLE;
}

/**
 * Aspect-independent radial distortion ratio `r_src / r` for normalized half-diagonal radius `r >= 0`.
 * - Exact derivative `dr_src/dr = 1.0` and zero curvature at `r = 0` (zero center drift, zero dead-zone kink).
 * - `direction === 'in'` (Reverse Lens Distortion): inverse-FOV `atan(kr)/k` blended with conformal stereographic
 *   `2*atan(kr/2)/k` so edges stretch outward cleanly like diving through wide cine glass.
 * - `direction === 'out'` (Barrel Pull-Out): exact reciprocal smooth Brown-Conrady / inverse radial pull-out `r / r_in`.
 */
export function opticalRadialRatio(r: number, fovRad: number, direction: TransitionDirection): number {
  if (fovRad <= 1e-5 || r <= 1e-6) return 1;
  const k = Math.tan(Math.min(fovRad, MAX_CLAMPED_FOV_RAD) * 0.5);
  if (k <= 1e-5) return 1;
  const kr = k * r;
  const rIn =
    (1 - STEREOGRAPHIC_BLEND) * (Math.atan(kr) / k) +
    STEREOGRAPHIC_BLEND * ((2 * Math.atan(0.5 * kr)) / k);
  switch (direction) {
    case 'in':
      return rIn / r;
    case 'out':
      return r / rIn;
    default: {
      const unhandled: never = direction;
      throw new Error(`Unknown transition direction: ${String(unhandled)}`);
    }
  }
}

/**
 * Unified aspect-corrected float UV mapping combining zoom `1 / scale` and circularly isotropic inverse-FOV
 * Optics Compensation normalized by half-diagonal `S = 0.5 * hypot(width, height)`.
 * Produces identical radial curvature across 16x9, 9x16, and 4x5 with zero center drift.
 */
export function sampleOpticalUv(
  u: number,
  v: number,
  width: number,
  height: number,
  params: OpticalWarpParams,
): OpticalUv {
  const halfDiag = 0.5 * Math.hypot(width, height);
  if (halfDiag <= 0) return { u, v };
  const fx = params.focusX;
  const fy = params.focusY;
  const scale = params.scale > 1e-6 ? params.scale : 1;
  const du = u - fx;
  const dv = v - fy;
  const r = Math.hypot(du * width, dv * height) / halfDiag;
  const radialRatio = opticalRadialRatio(r, params.fovRad, params.direction);
  const invScale = radialRatio / scale;
  return {
    u: fx + du * invScale,
    v: fy + dv * invScale,
  };
}

/**
 * Evaluates the exact analytical 180° (or custom) shutter-chord optical endpoints `t - shutter/2 → t + shutter/2`
 * centered on `frame` for radial zoom blur integration. Boundary frames (such as incoming frame 0) mirror the
 * interior half-chord symmetrically around `center` so radial streak energy matches 1:1 across the cut with zero bias.
 */
export function sampleOpticalShutterChord(
  beat: Pick<Beat, 'inTransition' | 'outTransition' | 'durationFrames'>,
  frame: number,
  durationFrames: number = beat.durationFrames,
  shutterAngle = 180,
): OpticalShutterChord {
  const center = sampleBeatTransition(beat, frame, durationFrames);
  const centerParams: OpticalWarpParams = {
    scale: center.scale,
    fovRad: center.fovRad,
    direction: center.direction,
    focusX: center.focusX,
    focusY: center.focusY,
  };
  if (!center.active) {
    return { center, start: centerParams, end: centerParams, active: false };
  }

  const halfShutter = clamp(shutterAngle, 0, 360) / 720;
  if (halfShutter <= 1e-6) {
    return { center, start: centerParams, end: centerParams, active: true };
  }

  const t0 = frame - halfShutter;
  const t1 = frame + halfShutter;

  let startScale: number;
  let startFovRad: number;
  let endScale: number;
  let endFovRad: number;

  if (t0 < 0) {
    const s1 = sampleBeatTransition(beat, Math.min(durationFrames, t1), durationFrames);
    endScale = s1.active && s1.edge === center.edge ? s1.scale : 1;
    endFovRad = s1.active && s1.edge === center.edge ? s1.fovRad : 0;
    startScale = clamp((center.scale * center.scale) / Math.max(1e-4, endScale), 0.15, 10);
    startFovRad = clamp(2 * center.fovRad - endFovRad, 0, MAX_CLAMPED_FOV_RAD);
  } else if (t1 > durationFrames) {
    const s0 = sampleBeatTransition(beat, Math.max(0, t0), durationFrames);
    startScale = s0.active && s0.edge === center.edge ? s0.scale : 1;
    startFovRad = s0.active && s0.edge === center.edge ? s0.fovRad : 0;
    endScale = clamp((center.scale * center.scale) / Math.max(1e-4, startScale), 0.15, 10);
    endFovRad = clamp(2 * center.fovRad - startFovRad, 0, MAX_CLAMPED_FOV_RAD);
  } else {
    const s0 = sampleBeatTransition(beat, t0, durationFrames);
    const s1 = sampleBeatTransition(beat, t1, durationFrames);
    startScale = s0.active && s0.edge === center.edge ? s0.scale : 1;
    startFovRad = s0.active && s0.edge === center.edge ? s0.fovRad : 0;
    endScale = s1.active && s1.edge === center.edge ? s1.scale : 1;
    endFovRad = s1.active && s1.edge === center.edge ? s1.fovRad : 0;
  }

  return {
    center,
    start: {
      scale: startScale,
      fovRad: startFovRad,
      direction: center.direction,
      focusX: center.focusX,
      focusY: center.focusY,
    },
    end: {
      scale: endScale,
      fovRad: endFovRad,
      direction: center.direction,
      focusX: center.focusX,
      focusY: center.focusY,
    },
    active: true,
  };
}

/** Seamless mirror-edge UV reflection: exact identity on [0, 1], continuous triangle reflection outside. */
export function mirrorUv(t: number): number {
  if (t >= 0 && t <= 1) return t;
  const m = ((t % 2) + 2) % 2;
  return 1 - Math.abs(m - 1);
}

/** True when Phone3D directly executes the true-3D wide-FOV camera dolly for this transition sample. */
export function usesPhone3DWideDolly(beat: Beat, sample: BeatTransitionSample): boolean {
  return beat.type === 'phone' && beat.device.kind === 'webgl3d' && sample.active && sample.warpStrength > 0;
}

/** True when ScenePlate renders via the live WebGL2 `SceneWarpCanvas` shader in preview mode. */
export function usesScenePreviewWarp(beat: Beat, sample: BeatTransitionSample): boolean {
  return beat.type === 'scene' && sample.active && sample.warpStrength > 0;
}
