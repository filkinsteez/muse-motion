import type { FormatSpec } from '../../engine/formats.js';
import type { Easing, Frame, PhoneBeat, PhoneMove, PhonePunchIn, Rect } from '../../engine/schema.js';
import { EASINGS, progress } from '../../engine/easing.js';
import {
  matchBlendedEase,
  matchFrames,
  phoneMotion,
  phonePunchIn,
  punchInMode,
  resolvePunchInForFormat,
  zoomPunchInProgress,
} from '../device/motion.js';
import { resolveTurn } from './specs.js';

const DEG2RAD = Math.PI / 180;

/** Share of the cross-match rotational sweep covered by the pre-cut ramp. */
const MATCH_ROT_RAMP_SHARE = 0.22;
/** Cap on the post-cut ease share so the cut itself skips across center cleanly (~54% skip). */
const MATCH_ROT_EASE_MAX_SHARE = 0.24;

export interface Phone3DPose {
  /** Pixel translation from rest position (from phoneMotion, continuous for sub-frame motion blur). */
  txPx: number;
  tyPx: number;
  /** Subtle depth push-back during entrance/exit (world units, 0 at rest). */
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
  /** True when the phone is settled dead front-on with zero rotation and zero translation offset. */
  isSettledFrontOn: boolean;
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
  return EASINGS[easing](t);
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
  const punch = phonePunchIn(beat, frame, restRect ?? bounds, format.id);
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

  // Wide shot entrance turn: start -> wide rest angle (`turn.*EndDeg`).
  const wideYaw = turn.yawEndDeg;
  const widePitch = turn.pitchEndDeg;
  const wideRoll = turn.rollEndDeg;
  let yawDeg = turn.yawStartDeg + (wideYaw - turn.yawStartDeg) * enterTurn;
  let pitchDeg = turn.pitchStartDeg + (widePitch - turn.pitchStartDeg) * enterTurn;
  let rollDeg = turn.rollStartDeg + (wideRoll - turn.rollStartDeg) * enterTurn;

  // Dynamic 3D cross-match / punch-in hero tilt (per-format aware).
  // Crosses smoothly from the wide pose (`wide*`) to the target punch-in hero angle (`framing.*Deg`).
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
      deltaYaw = framing.yawDeg - wideYaw;
      deltaPitch = framing.pitchDeg - widePitch;
      deltaRoll = framing.rollDeg - wideRoll;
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
    yawDeg += (-turn.yawStartDeg - turn.yawEndDeg) * exitTurn;
    pitchDeg += (turn.pitchStartDeg - turn.pitchEndDeg) * exitTurn;
    rollDeg += (-turn.rollStartDeg - turn.rollEndDeg) * exitTurn;
  }

  // Subtle depth arc during entrance/exit: glides slightly forward into focus as it settles and prevents edge clipping at wider turns.
  const tzWorld = -0.22 * (1 - enterTurn) - 0.22 * exitTurn;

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
    Math.abs(rollRad) < 1e-6;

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
    isSettledFrontOn,
  };
}
