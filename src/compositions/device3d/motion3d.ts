import { getPhoneRest } from '../../engine/defaults.js';
import type { FormatSpec } from '../../engine/formats.js';
import { phoneRestRect } from '../../engine/geometry.js';
import type {
  DeviceOverlay,
  Easing,
  Frame,
  Phone3DKeyframePose,
  PhoneBeat,
  PhoneMove,
  PhonePunchIn,
  Rect,
} from '../../engine/schema.js';
import { clamp, progress, resolveEasing } from '../../engine/easing.js';
import { monotoneCubic } from '../../engine/spline.js';
import { deviceOverlayAsPhoneBeat } from '../../engine/timeline.js';
import {
  matchBlendedEase,
  matchFrames,
  phoneMotion,
  phonePunchIn,
  punchInMode,
  resolvePunchInForFormat,
  zoomPunchInProgress,
} from '../device/motion.js';
import { PHONE_3D_ASPECT, resolveTurn } from './specs.js';

const DEG2RAD = Math.PI / 180;

/** World-unit Z recession per unit of pose `depth` (`depth: -1` recedes 0.55 world units behind hero plane). */
export const DEPTH_WORLD_SCALE = 0.55;

/** Share of the cross-match rotational sweep covered by the pre-cut ramp. */
const MATCH_ROT_RAMP_SHARE = 0.22;
/** Cap on the post-cut ease share so the cut itself skips across center cleanly (~54% skip). */
const MATCH_ROT_EASE_MAX_SHARE = 0.24;

export interface Phone3DPose {
  /** Pixel translation from rest position (from phoneMotion, continuous for sub-frame motion blur). */
  txPx: number;
  tyPx: number;
  /** Subtle depth push-back during entrance/exit + pose depth recession (world units, 0 at front rest). */
  tzWorld: number;
  /** Euler angles in radians (applied in 'YXZ' order so yaw/pitch/roll feel natural). */
  yawRad: number;
  pitchRad: number;
  rollRad: number;
  /** Eased entrance progress 0..1. */
  arrival: number;
  /** Eased exit progress 0..1. */
  departure: number;
  /** Punch-in zoom multiplier (1 at rest → punchIn.scale). */
  punchScale: number;
  /** Punch-in pixel offset of the phone center so `(focusX, focusY)` stays pinned during zoom. */
  punchOffsetX: number;
  punchOffsetY: number;
  /** Eased punch-in progress 0..1. */
  punchProgress: number;
  /** Evaluated center & height in frame px after keyframe poses (before punch-in and entrance/exit). */
  cx: number;
  cy: number;
  height: number;
  /** Instantaneous depth (0 = front hero, negative = recessed e.g. -1). Drives tzWorld & dynamic zIndex. */
  depth: number;
  /** Instantaneous opacity 0..1 (e.g. 0.55 when recessed in back, 1.0 in front — no Gaussian blur). */
  opacity: number;
  /** Active pose id if a keyframe pose has started by this frame (interpolating or holding), else null. */
  activePoseId: string | null;
  /** True when the phone is settled dead front-on with zero rotation and zero translation offset. */
  isSettledFrontOn: boolean;
}

export interface ResolvedKeyframeState {
  cx: number;
  cy: number;
  height: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  depth: number;
  opacity: number;
  activePoseId: string | null;
}

/**
 * Evaluates chained `Phone3DKeyframePose` transitions deterministically at `frame`.
 * Smoothly interpolates layout (`cx`, `cy`, `height`), 3D rotation (`yawDeg`, `pitchDeg`, `rollDeg`),
 * depth recession (`depth`), lateral/vertical orbital bow (`arcX`/`arcY` via `sin(π * e)`), and `opacity`.
 * With `poseInterpolation: 'smooth'`, chained poses glide through their targets instead of stopping on each.
 */
export function evaluateKeyframePoses(opts: {
  beat: PhoneBeat;
  frame: Frame;
  format: FormatSpec;
  wideYaw: number;
  widePitch: number;
  wideRoll: number;
}): ResolvedKeyframeState {
  const { beat, frame, format, wideYaw, widePitch, wideRoll } = opts;
  const baseRest = getPhoneRest(beat, format);
  let state: ResolvedKeyframeState = {
    cx: baseRest.cx,
    cy: baseRest.cy,
    height: baseRest.height,
    yawDeg: wideYaw,
    pitchDeg: widePitch,
    rollDeg: wideRoll,
    depth: 0,
    opacity: 1,
    activePoseId: null,
  };
  const poses = beat.poses;
  if (!poses || poses.length === 0) return state;

  const sorted: { pose: Phone3DKeyframePose; index: number }[] = poses
    .map((pose, index) => ({ pose, index }))
    .sort((a, b) => a.pose.startFrame - b.pose.startFrame || a.index - b.index);

  const interpolation = beat.poseInterpolation ?? 'eased';
  switch (interpolation) {
    case 'eased':
      for (const { pose } of sorted) {
        if (frame < pose.startFrame) break;
        state = easedPoseState(state, pose, frame, format);
      }
      return state;
    case 'smooth':
      for (const run of smoothPoseRuns(sorted.map(({ pose }) => pose))) {
        if (frame < run[0]!.startFrame) break;
        state = run.length === 1 ? easedPoseState(state, run[0]!, frame, format) : smoothRunState(state, run, frame, format);
      }
      return state;
    default: {
      const unhandled: never = interpolation;
      throw new Error(`Unknown pose interpolation: ${String(unhandled)}`);
    }
  }
}

/** Where `pose` takes the phone from `state`: channels the pose leaves unset keep their current value. */
function poseTarget(state: ResolvedKeyframeState, pose: Phone3DKeyframePose, format: FormatSpec): ResolvedKeyframeState {
  const poseLayout = pose.layout?.[format.id];
  return {
    cx: poseLayout?.cx ?? state.cx,
    cy: poseLayout?.cy ?? state.cy,
    height: poseLayout?.height ?? state.height,
    yawDeg: pose.yawDeg ?? state.yawDeg,
    pitchDeg: pose.pitchDeg ?? state.pitchDeg,
    rollDeg: pose.rollDeg ?? state.rollDeg,
    depth: pose.depth ?? state.depth,
    opacity: clamp(pose.opacity ?? state.opacity, 0, 1),
    activePoseId: pose.id,
  };
}

/** One pose eased from `state` to its target, stopping dead on arrival. */
function easedPoseState(state: ResolvedKeyframeState, pose: Phone3DKeyframePose, frame: Frame, format: FormatSpec): ResolvedKeyframeState {
  const target = poseTarget(state, pose, format);
  if (pose.durationFrames <= 0 || frame >= pose.startFrame + pose.durationFrames) return target;

  const t = clamp((frame - pose.startFrame) / pose.durationFrames, 0, 1);
  const e = resolveEasing(pose.easing)(t);
  const bow = Math.sin(Math.PI * e);
  const height = state.height + (target.height - state.height) * e;
  const phoneWidth = height * PHONE_3D_ASPECT;
  const cx = state.cx + (target.cx - state.cx) * e + (pose.arcX ?? 0) * phoneWidth * bow;
  const cy = state.cy + (target.cy - state.cy) * e + (pose.arcY ?? 0) * height * bow;

  return {
    cx,
    cy,
    height,
    yawDeg: state.yawDeg + (target.yawDeg - state.yawDeg) * e,
    pitchDeg: state.pitchDeg + (target.pitchDeg - state.pitchDeg) * e,
    rollDeg: state.rollDeg + (target.rollDeg - state.rollDeg) * e,
    depth: state.depth + (target.depth - state.depth) * e,
    opacity: clamp(state.opacity + (target.opacity - state.opacity) * e, 0, 1),
    activePoseId: pose.id,
  };
}

const SPLINE_CHANNELS = ['cx', 'cy', 'height', 'yawDeg', 'pitchDeg', 'rollDeg', 'depth', 'opacity'] as const;

/**
 * Groups start-sorted poses into smooth runs: a pose joins the run before it when it starts at or before that run's
 * end and finishes after it. Zero-duration poses (cuts) and poses after a gap start a new run.
 */
export function smoothPoseRuns(sorted: readonly Phone3DKeyframePose[]): Phone3DKeyframePose[][] {
  const runs: Phone3DKeyframePose[][] = [];
  for (const pose of sorted) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    const lastEnd = last ? last.startFrame + last.durationFrames : 0;
    const joins =
      run !== undefined &&
      last !== undefined &&
      last.durationFrames > 0 &&
      pose.durationFrames > 0 &&
      pose.startFrame <= lastEnd &&
      pose.startFrame + pose.durationFrames > lastEnd;
    if (joins) run.push(pose);
    else runs.push([pose]);
  }
  return runs;
}

/**
 * A chain of poses played as one glide from `state`: each pose's target is a waypoint reached exactly at that pose's
 * end frame. Progress through the whole run follows the first pose's easing; each channel follows a monotone cubic
 * through its waypoints in that eased progress, so velocity stays continuous at every waypoint (a channel only slows
 * to zero where it turns around or holds) and the run starts and finishes at rest like a single eased pose.
 */
function smoothRunState(
  state: ResolvedKeyframeState,
  run: readonly Phone3DKeyframePose[],
  frame: Frame,
  format: FormatSpec,
): ResolvedKeyframeState {
  const waypoints: ResolvedKeyframeState[] = [state];
  for (const pose of run) waypoints.push(poseTarget(waypoints[waypoints.length - 1]!, pose, format));
  const ends = run.map((pose) => pose.startFrame + pose.durationFrames);
  const start = run[0]!.startFrame;
  const end = ends[ends.length - 1]!;
  if (frame >= end) return waypoints[waypoints.length - 1]!;

  const ease = resolveEasing(run[0]!.easing);
  const knots = [0, ...ends.map((f) => ease((f - start) / (end - start)))];
  const g = ease(clamp((frame - start) / (end - start), 0, 1));
  const next: ResolvedKeyframeState = { ...state };
  for (const channel of SPLINE_CHANNELS) {
    next[channel] = monotoneCubic(
      knots,
      waypoints.map((w) => w[channel]),
    )(g);
  }

  let segment = 0;
  while (segment < run.length - 1 && frame >= ends[segment]!) segment++;
  const pose = run[segment]!;
  const from = knots[segment]!;
  const to = knots[segment + 1]!;
  const u = to > from ? clamp((g - from) / (to - from), 0, 1) : 1;
  // Smoothstep inside the bow keeps the arc's own velocity at zero on both waypoints.
  const bow = Math.sin(Math.PI * u * u * (3 - 2 * u));
  next.cx += (pose.arcX ?? 0) * next.height * PHONE_3D_ASPECT * bow;
  next.cy += (pose.arcY ?? 0) * next.height * bow;
  next.opacity = clamp(next.opacity, 0, 1);
  next.activePoseId = pose.id;
  return next;
}

/** Keyframe-pose container opacity of a phone beat at a (fractional) frame; 1 when it has no poses. */
export function phoneBeatPoseOpacity(beat: PhoneBeat, frame: Frame, format: FormatSpec): number {
  return evaluateKeyframePoses({ beat, frame, format, wideYaw: 0, widePitch: 0, wideRoll: 0 }).opacity;
}

function linearMove(move: PhoneMove, frame: Frame): number {
  if (move.durationFrames <= 0) return frame >= move.startFrame ? 1 : 0;
  return progress(frame, move.startFrame, move.durationFrames, 'linear');
}

/**
 * Follow-through rotation easing: preserves exact startFrame (0) and settleFrame (1, zero velocity)
 * while letting fast quint/expo positional entrances keep a cinematic, clearly visible 3/4 turn
 * across frames 2–16 before gliding cleanly to `turn.*EndDeg` at settleFrame with zero overshoot.
 */
function turnEase(t: number, easing: Easing): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (easing === 'easeOutQuint' || easing === 'easeOutExpo') {
    return 1 - Math.pow(1 - t, 2.0);
  }
  return resolveEasing(easing)(t);
}

/**
 * Strictly monotonic, strictly decelerating asymptotic curve: 0 at t=0, approaches 1 as t→∞.
 * Derivative `tau / (t + tau)^2 > 0` forever: never hits a dead stop and NEVER reverses direction.
 */
export function asymptoticDrift(tSec: number, tau = 0.85): number {
  return tSec <= 0 ? 0 : tSec / (tSec + tau);
}

/** Linear cruise share for 3D hold drift so angular velocity stays visibly alive right through the final frame. */
export const HOLD_DRIFT_CRUISE = 0.7;

/**
 * Strictly monotonic, C¹ continuous hold drift curve normalized to the hold span:
 *   g(u) = (1 - cruise) * (1 - (1 - min(u, 1))^2) + cruise * u
 * Decelerates softly into a steady studio cruise (`g'(u) = cruise > 0`) that reaches `g(1) = 1`
 * at the beat cut and stays C¹ continuous beyond `u = 1` without ever stalling or reversing.
 */
export function sustainedHoldDrift(elapsedFrames: number, holdDurationFrames: number, cruise = HOLD_DRIFT_CRUISE): number {
  if (elapsedFrames <= 0) return 0;
  const span = Math.max(1, holdDurationFrames);
  const u = elapsedFrames / span;
  const uc = Math.min(u, 1);
  return (1 - cruise) * (1 - (1 - uc) * (1 - uc)) + cruise * u;
}

/**
 * Cross-match rotational share (0 at wide angle → 1 at target hero tilt) with exact C¹ angular velocity
 * matching across `frame === cut`:
 *  - Pre-cut `[cut - ramp, cut)`: cubic ease-in across `MATCH_ROT_RAMP_SHARE` (22%), hitting peak velocity
 *    `3 * 0.22 / ramp` at `cut⁻`.
 *  - At `cut`: skips the middle ~54% across center onto `1 - easeShare`, leaving at the EXACT same velocity
 *    `3 * 0.22 / ramp` and decelerating via blended ease-out over `ease` frames to 1 (cruising smoothly
 *    through the final frame when `cut + ease` reaches the end of the beat).
 */
function matchRotationShare(punch: PhonePunchIn, frame: number, beatDurationFrames?: number): number {
  const { ramp, ease } = matchFrames(punch);
  const cut = punch.startFrame;
  if (frame < cut) {
    if (ramp <= 0 || frame <= cut - ramp) return 0;
    const u = (frame - (cut - ramp)) / ramp;
    return MATCH_ROT_RAMP_SHARE * u * u * u;
  }
  if (ramp <= 0 || ease <= 0 || frame >= cut + ease) return 1;
  const easeShare = Math.min(MATCH_ROT_EASE_MAX_SHARE, (MATCH_ROT_RAMP_SHARE * ease) / ramp);
  const slopeAt0 = (3 * MATCH_ROT_RAMP_SHARE * ease) / (ramp * easeShare);
  const w = (frame - cut) / ease;
  const cruise = beatDurationFrames !== undefined && cut + ease >= beatDurationFrames - 1;
  return 1 - easeShare * (1 - matchBlendedEase(w, slopeAt0, undefined, cruise));
}

/**
 * Deterministic 3D phone pose as a pure function of beatFrame.
 * Zero timers, zero wall clock, zero Math.random.
 */
export function computePhone3DPose(opts: {
  beat: PhoneBeat;
  frame: Frame;
  fps: number;
  bounds: Rect;
  format: FormatSpec;
  restRect?: Rect;
}): Phone3DPose {
  const { beat, frame, bounds, format, restRect } = opts;
  const move2d = phoneMotion(beat, frame, bounds, format);
  const turn = resolveTurn(beat.device.kind === 'webgl3d' ? beat.device.turn : undefined);

  const { entrance, exit } = beat;
  const hasEntrance = entrance.direction !== 'none';
  const enterLin = hasEntrance ? linearMove(entrance, frame) : 1;
  const enterTurn = hasEntrance ? turnEase(enterLin, entrance.easing) : 1;

  let exitTurn = 0;
  if (exit && exit.direction !== 'none') {
    const exitLin = linearMove(exit, frame);
    exitTurn = 1 - turnEase(1 - exitLin, exit.easing);
  }

  // Wide shot entrance turn + optional keyframe poses (evaluated cleanly between entrance and exit).
  const wideYaw = turn.yawEndDeg;
  const widePitch = turn.pitchEndDeg;
  const wideRoll = turn.rollEndDeg;
  const poseState = evaluateKeyframePoses({ beat, frame, format, wideYaw, widePitch, wideRoll });
  const hasPoses = (beat.poses?.length ?? 0) > 0;
  const punchRestRect = hasPoses
    ? phoneRestRect({ cx: poseState.cx, cy: poseState.cy, height: poseState.height }, PHONE_3D_ASPECT)
    : (restRect ?? bounds);
  const punch = phonePunchIn(beat, frame, punchRestRect, format.id);

  let yawDeg = turn.yawStartDeg + (poseState.yawDeg - turn.yawStartDeg) * enterTurn;
  let pitchDeg = turn.pitchStartDeg + (poseState.pitchDeg - turn.pitchStartDeg) * enterTurn;
  let rollDeg = turn.rollStartDeg + (poseState.rollDeg - turn.rollStartDeg) * enterTurn;

  // Dynamic 3D cross-match / punch-in hero tilt (per-format aware).
  // Crosses smoothly from the current pose (`poseState.*Deg`) to the target punch-in hero angle (`framing.*Deg`).
  let postPunchCutFrame: number | null = null;
  let deltaYaw = 0;
  let deltaPitch = 0;
  let deltaRoll = 0;
  const stay = 1 - exitTurn;

  if (beat.punchIn) {
    const p = beat.punchIn;
    const ov = p.formats?.[format.id];
    const hasExplicitTilt =
      ov?.yawDeg !== undefined ||
      ov?.pitchDeg !== undefined ||
      ov?.rollDeg !== undefined ||
      p.yawDeg !== undefined ||
      p.pitchDeg !== undefined ||
      p.rollDeg !== undefined;
    const framing = resolvePunchInForFormat(p, format.id);
    if (hasExplicitTilt) {
      deltaYaw = framing.yawDeg - poseState.yawDeg;
      deltaPitch = framing.pitchDeg - poseState.pitchDeg;
      deltaRoll = framing.rollDeg - poseState.rollDeg;
      const mode = punchInMode(p);
      const cut = p.startFrame;
      let share = 0;
      switch (mode) {
        case 'match':
          share = matchRotationShare(p, frame, beat.durationFrames);
          if (frame >= cut) postPunchCutFrame = cut;
          break;
        case 'cut':
          if (frame >= cut) {
            share = 1;
            postPunchCutFrame = cut;
          }
          break;
        case 'zoom':
          // Zoom mode: smoothly interpolate from wide pose to hero tilt alongside zoom progress.
          share = zoomPunchInProgress(p, frame, beat.durationFrames);
          if (frame >= p.startFrame + p.durationFrames) postPunchCutFrame = p.startFrame + p.durationFrames;
          break;
        default: {
          const unhandled: never = mode;
          throw new Error(`Unknown punch-in mode: ${String(unhandled)}`);
        }
      }
      if (share !== 0) {
        yawDeg += deltaYaw * share * stay;
        pitchDeg += deltaPitch * share * stay;
        rollDeg += deltaRoll * share * stay;
      }
    }
  }

  // Strictly monotonic sustained drift during hold: glides smoothly into a steady studio cruise
  // all the way to the final frame (never oscillates, never stalls in the last 2 seconds).
  if (turn.holdFloatDeg > 0) {
    const holdWeight = enterTurn * stay;
    const holdEndFrame = exit && exit.direction !== 'none' ? exit.startFrame : beat.durationFrames;
    if (postPunchCutFrame !== null) {
      // Continue monotonically in the exact same rotational direction as the cross-match / punch-in tilt.
      const g = sustainedHoldDrift(frame - postPunchCutFrame, holdEndFrame - postPunchCutFrame);
      const dirYaw = Math.sign(deltaYaw) || Math.sign(turn.yawEndDeg - turn.yawStartDeg) || 1;
      const dirPitch = Math.sign(deltaPitch) || Math.sign(turn.pitchEndDeg - turn.pitchStartDeg) || -1;
      const dirRoll = Math.sign(deltaRoll) || Math.sign(turn.rollEndDeg - turn.rollStartDeg) || 1;
      yawDeg += dirYaw * turn.holdFloatDeg * 1.35 * g * stay;
      pitchDeg += dirPitch * turn.holdFloatDeg * 0.45 * g * stay;
      rollDeg += dirRoll * turn.holdFloatDeg * 0.2 * g * stay;
    } else if (hasEntrance) {
      // Wide hold after entrance: continue monotonically in the entrance turn's exact travel direction.
      const settleFrame = entrance.startFrame + entrance.durationFrames;
      const g = sustainedHoldDrift(frame - settleFrame, holdEndFrame - settleFrame);
      const dirYaw = Math.sign(turn.yawEndDeg - turn.yawStartDeg) || -Math.sign(turn.yawEndDeg) || 1;
      const dirPitch = Math.sign(turn.pitchEndDeg - turn.pitchStartDeg) || -Math.sign(turn.pitchEndDeg) || -1;
      const dirRoll = Math.sign(turn.rollEndDeg - turn.rollStartDeg) || -Math.sign(turn.rollEndDeg) || 1;
      yawDeg += dirYaw * turn.holdFloatDeg * g * holdWeight;
      pitchDeg += dirPitch * turn.holdFloatDeg * 0.45 * g * holdWeight;
      rollDeg += dirRoll * turn.holdFloatDeg * 0.2 * g * holdWeight;
    } else {
      // Close-up hold without entrance sweep (e.g. hero-tilted payoff): glide monotonically toward front-on.
      const g = sustainedHoldDrift(frame, holdEndFrame);
      const dirYaw = -Math.sign(turn.yawEndDeg) || 1;
      const dirPitch = -Math.sign(turn.pitchEndDeg) || -1;
      const dirRoll = -Math.sign(turn.rollEndDeg) || 1;
      yawDeg += dirYaw * turn.holdFloatDeg * 1.4 * g * stay;
      pitchDeg += dirPitch * turn.holdFloatDeg * 0.45 * g * stay;
      rollDeg += dirRoll * turn.holdFloatDeg * 0.2 * g * stay;
    }
  }

  if (exitTurn > 0) {
    yawDeg += (-turn.yawStartDeg - poseState.yawDeg) * exitTurn;
    pitchDeg += (turn.pitchStartDeg - poseState.pitchDeg) * exitTurn;
    rollDeg += (-turn.rollStartDeg - poseState.rollDeg) * exitTurn;
  }

  // Depth recession (from pose `depth`) + subtle entrance/exit depth arc.
  const tzWorld = poseState.depth * DEPTH_WORLD_SCALE - 0.22 * (1 - enterTurn) - 0.22 * exitTurn;

  // Sign conventions:
  //   yawRad:   standard +Y rotation (negative turns screen left, revealing right rail; positive reveals left rail)
  //   pitchRad: positive pitchDeg tilts screen slightly upward so bottom rail (USB-C) is visible when rising -> -X rotation
  //   rollRad:  +Z counter-clockwise roll
  const yawRad = yawDeg * DEG2RAD + 0;
  const pitchRad = -pitchDeg * DEG2RAD + 0;
  const rollRad = rollDeg * DEG2RAD + 0;

  const isSettledFrontOn =
    move2d.x === 0 &&
    move2d.y === 0 &&
    Math.abs(tzWorld) < 1e-6 &&
    Math.abs(yawRad) < 1e-6 &&
    Math.abs(pitchRad) < 1e-6 &&
    Math.abs(rollRad) < 1e-6 &&
    Math.abs(poseState.depth) < 1e-6 &&
    Math.abs(poseState.opacity - 1) < 1e-6;

  return {
    txPx: move2d.x,
    tyPx: move2d.y,
    tzWorld,
    yawRad,
    pitchRad,
    rollRad,
    arrival: move2d.arrival,
    departure: move2d.departure,
    punchScale: punch.scale,
    punchOffsetX: punch.offsetX,
    punchOffsetY: punch.offsetY,
    punchProgress: punch.progress,
    cx: poseState.cx,
    cy: poseState.cy,
    height: poseState.height,
    depth: poseState.depth,
    opacity: poseState.opacity,
    activePoseId: poseState.activePoseId,
    isSettledFrontOn,
  };
}

export interface EvaluatedDeviceOverlay {
  overlay: DeviceOverlay;
  phoneBeat: PhoneBeat;
  localFrame: Frame;
  index: number;
  pose: Phone3DPose;
  depth: number;
  opacity: number;
  zIndex: number;
  /** True when at least one other active phone overlay sits behind this phone (`other.depth < this.depth`). */
  hasBehind: boolean;
  /** Smooth 0..1 elevation drop-shadow strength on the front phone when another phone sits behind it. */
  depthShadowStrength: number;
}

/**
 * Evaluates all active device overlays at global `frame` and dynamically depth-sorts them back-to-front
 * (`zIndex = baseZIndex + rank`, tie-broken by `zOrder ?? lane ?? index`).
 * Shared by Sequence.tsx (rendering) and StageOverlays.tsx (hitboxes) so front↔back swaps always agree 1:1.
 */
export function evaluateAndSortDeviceOverlays(opts: {
  overlays: readonly { overlay: DeviceOverlay; index: number }[];
  frame: Frame;
  fps: number;
  format: FormatSpec;
  baseZIndex?: number;
}): EvaluatedDeviceOverlay[] {
  const { overlays, frame, fps, format, baseZIndex = 20 } = opts;
  const evaluated = overlays.map(({ overlay, index }) => {
    const phoneBeat = deviceOverlayAsPhoneBeat(overlay);
    const localFrame = frame - overlay.startFrame;
    const rest = getPhoneRest(phoneBeat, format);
    const restRect = phoneRestRect(rest, PHONE_3D_ASPECT);
    const pose = computePhone3DPose({ beat: phoneBeat, frame: localFrame, fps, bounds: restRect, format, restRect });
    return {
      overlay,
      phoneBeat,
      localFrame,
      index,
      pose,
      depth: pose.depth,
      opacity: pose.opacity,
      zIndex: baseZIndex,
      hasBehind: false,
      depthShadowStrength: 0,
    };
  });

  evaluated.sort((a, b) => {
    if (Math.abs(a.depth - b.depth) > 1e-6) return a.depth - b.depth;
    const tieA = a.overlay.zOrder ?? a.overlay.lane ?? a.index;
    const tieB = b.overlay.zOrder ?? b.overlay.lane ?? b.index;
    if (tieA !== tieB) return tieA - tieB;
    return a.index - b.index;
  });

  for (let rank = 0; rank < evaluated.length; rank++) {
    const item = evaluated[rank]!;
    item.zIndex = baseZIndex + rank;
    let maxBehindDelta = 0;
    for (const other of evaluated) {
      if (other.overlay.id === item.overlay.id) continue;
      if (other.depth < item.depth - 1e-4) {
        maxBehindDelta = Math.max(maxBehindDelta, item.depth - other.depth);
      }
    }
    item.hasBehind = maxBehindDelta > 0;
    item.depthShadowStrength = item.hasBehind ? clamp(maxBehindDelta / 0.35, 0, 1) : 0;
  }

  return evaluated;
}
