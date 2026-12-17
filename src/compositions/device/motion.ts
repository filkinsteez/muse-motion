import type { Easing, FormatId, PhoneBeat, PhoneMove, PhonePunchIn, PhonePunchInMode, Point, Rect } from '../../engine/schema.js';
import type { FormatSpec } from '../../engine/formats.js';
import { easingBezier, isEasingPreset, progress, resolveEasing } from '../../engine/easing.js';

/** Translation that puts `bounds` fully outside the frame on the given side. */
export function offscreenOffset(direction: PhoneMove['direction'], bounds: Rect, format: FormatSpec): Point {
  switch (direction) {
    case 'bottom':
      return { x: 0, y: format.height - bounds.y };
    case 'top':
      return { x: 0, y: -(bounds.y + bounds.height) };
    case 'left':
      return { x: -(bounds.x + bounds.width), y: 0 };
    case 'right':
      return { x: format.width - bounds.x, y: 0 };
    case 'none':
      return { x: 0, y: 0 };
    default: {
      const unhandled: never = direction;
      throw new Error(`Unknown phone move direction: ${String(unhandled)}`);
    }
  }
}

function linear(move: PhoneMove, frame: number): number {
  if (move.durationFrames <= 0) return frame >= move.startFrame ? 1 : 0;
  return progress(frame, move.startFrame, move.durationFrames, 'linear');
}

export interface PhoneMotion {
  /** Translation of the device + screen layer from its rest position (continuous during motion for sub-frame blur; exact 0 at rest). */
  x: number;
  y: number;
  /** Eased entrance progress, 0 (off-screen) → 1 (at rest). */
  arrival: number;
  /** Eased exit progress, 0 (at rest) → 1 (off-screen). */
  departure: number;
}

/**
 * Phone position for a beat-relative (possibly fractional) frame. The exit plays the entrance curve
 * backwards, so an ease-out easing decelerates into rest on the way in and accelerates away on exit.
 * Preserves continuous sub-pixel coordinates while moving so sub-frame motion blur renders cleanly;
 * snaps to exact 0 when settled at rest.
 */
export function phoneMotion(beat: PhoneBeat, frame: number, bounds: Rect, format: FormatSpec): PhoneMotion {
  const { entrance, exit } = beat;
  const arrival = entrance.direction === 'none' ? 1 : resolveEasing(entrance.easing)(linear(entrance, frame));
  const from = offscreenOffset(entrance.direction, bounds, format);
  let x = from.x * (1 - arrival);
  let y = from.y * (1 - arrival);

  let departure = 0;
  if (exit && exit.direction !== 'none') {
    departure = 1 - resolveEasing(exit.easing)(1 - linear(exit, frame));
    const to = offscreenOffset(exit.direction, bounds, format);
    x += to.x * departure;
    y += to.y * departure;
  }

  const settled = arrival === 1 && departure === 0;
  if (settled) return { x: 0, y: 0, arrival, departure };

  return {
    x: Math.abs(x) < 1e-9 ? 0 : x + 0,
    y: Math.abs(y) < 1e-9 ? 0 : y + 0,
    arrival,
    departure,
  };
}

export interface PhonePunchInState {
  /** Scale multiplier applied to the phone (1 at rest → punchIn.scale when punched in). */
  scale: number;
  /**
   * Pixel offset applied to the phone center so `(focusX, focusY)` stays anchored in place during zoom (0 while a
   * match ramp zooms the wide shot around its center).
   */
  offsetX: number;
  offsetY: number;
  /** Punch-in progress 0..1: eased for a zoom; for a match, the share of the zoom in log scale. */
  progress: number;
}

/** Match punch-in defaults: frames of speeding-up zoom before the cut, and of easing into `scale` after it. */
export const MATCH_RAMP_FRAMES = 6;
export const MATCH_EASE_FRAMES = 10;
/** Share of the zoom, in log scale, that a match ramp covers by its cut. */
const MATCH_RAMP_SHARE = 0.2;
/** Most of the zoom the ease after a match cut may cover, so the cut itself always jumps more than half of it. */
const MATCH_EASE_MAX_SHARE = 0.24;

/** How a punch-in plays. Omitted: cut when durationFrames is 0, else zoom; a zoom with no duration is a cut. */
export function punchInMode(punch: PhonePunchIn): PhonePunchInMode {
  const mode = punch.mode ?? (punch.durationFrames > 0 ? 'zoom' : 'cut');
  return mode === 'zoom' && punch.durationFrames <= 0 ? 'cut' : mode;
}

/** A match punch-in's ramp and ease lengths. The ramp is cut short when it would start before the beat does. */
export function matchFrames(punch: PhonePunchIn): { ramp: number; ease: number } {
  return {
    ramp: Math.max(0, Math.min(punch.rampFrames ?? MATCH_RAMP_FRAMES, punch.startFrame)),
    ease: Math.max(0, punch.easeFrames ?? MATCH_EASE_FRAMES),
  };
}

/**
 * Two-term blended ease-out curve on w ∈ [0, 1] with exact initial slope `slopeAt0`:
 *  - `cruise = false` (mid-beat settle into a static hold):
 *      g(w) = (1 - tail) * (1 - (1 - w)^p) + tail * (1 - (1 - w)^2)
 *    Reaches `g'(1) === 0` cleanly so there is no velocity kink entering the hold.
 *  - `cruise = true` (ease spans to the beat's end cut, e.g. full-clip post-cut glide):
 *      g(w) = (1 - tail) * (1 - (1 - w)^p) + tail * w
 *    Decelerates smoothly off the match cut into a steady linear cruise (`g'(1) === tail > 0`)
 *    so the phone stays perceptibly alive right through the final frame.
 * Both modes preserve exact C¹ velocity matching at w = 0 (`g'(0) === slopeAt0`) and strict
 * monotonic deceleration (`g'(w) > 0, g''(w) <= 0` on [0, 1]).
 */
export const MATCH_EASE_TAIL = 0.14;
export const MATCH_CRUISE_TAIL = 0.34;
/** Linear cruise blend for full-clip ease-out zoom push-ins (e.g. payoff-phone) so velocity never stalls before the cut. */
export const ZOOM_CRUISE_TAIL = 0.72;

export function matchBlendedEase(
  w: number,
  slopeAt0: number,
  tail?: number,
  cruise = false,
): number {
  if (w <= 0) return 0;
  if (w >= 1) return 1;
  const effectiveTail = tail ?? (cruise ? MATCH_CRUISE_TAIL : MATCH_EASE_TAIL);
  const oneMinusW = 1 - w;
  if (cruise) {
    const p = Math.max(2.2, (slopeAt0 - effectiveTail) / (1 - effectiveTail));
    return (1 - effectiveTail) * (1 - Math.pow(oneMinusW, p)) + effectiveTail * w;
  }
  const p = Math.max(2.2, (slopeAt0 - 2 * effectiveTail) / (1 - effectiveTail));
  return (1 - effectiveTail) * (1 - Math.pow(oneMinusW, p)) + effectiveTail * (1 - oneMinusW * oneMinusW);
}

/**
 * Progress 0..1 of a `mode: 'zoom'` punch-in. When the zoom spans all the way to the end of the beat
 * (e.g. a full-clip subtle push-in on payoff-phone), ease-out curves blend with a sustained linear
 * cruise (`ZOOM_CRUISE_TAIL`) so camera motion decelerates softly off the cut without stalling in the
 * final 1–2 seconds. Mid-beat zooms that settle into a hold keep exact `EASINGS[easing]` (zero terminal velocity).
 */
export function zoomPunchInProgress(punch: PhonePunchIn, frame: number, beatDurationFrames?: number): number {
  const t = progress(frame, punch.startFrame, punch.durationFrames, 'linear');
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const easing = punch.easing ?? 'easeInOutCubic';
  const eased = resolveEasing(easing)(t);
  const runsToBeatEnd =
    beatDurationFrames !== undefined &&
    punch.durationFrames > 0 &&
    punch.startFrame + punch.durationFrames >= beatDurationFrames - 1;
  if (!runsToBeatEnd) return eased;
  return settlesAtEnd(easing) ? (1 - ZOOM_CRUISE_TAIL) * eased + ZOOM_CRUISE_TAIL * t : eased;
}

/** End speed below which a custom curve counts as coming to rest (ease-outs end near 0, linear at 1). */
const SETTLED_END_SPEED = 0.5;

/** Whether an easing decelerates into its end, so a zoom running to the beat's end would stall without a cruise. */
function settlesAtEnd(easing: Easing): boolean {
  if (!isEasingPreset(easing)) {
    const [, , x2, y2] = easingBezier(easing);
    return x2 < 1 && (1 - y2) / (1 - x2) < SETTLED_END_SPEED;
  }
  switch (easing) {
    case 'easeOutCubic':
    case 'easeOutQuint':
    case 'easeOutExpo':
    case 'easeInOutCubic':
    case 'easeInOutSine':
    case 'easeInOutSoft':
      return true;
    case 'linear':
    case 'easeInCubic':
      return false;
    default: {
      const unhandled: never = easing;
      throw new Error(`Unknown punch-in easing: ${String(unhandled)}`);
    }
  }
}

/**
 * Share of a match punch-in's zoom, in log scale, done at `frame`. A cubic ease-in ramp pushes the wide shot through
 * the first fifth by the cut at startFrame; the cut jumps more than half the zoom onto a two-term ease-out that
 * leaves at the ramp's arrival speed and glides all the way to `startFrame + easeFrames` (cruising smoothly right
 * through the final frame when the ease runs to the beat's end).
 * Matching the speed of ln(scale) makes the close-up open up exactly as fast as the wide shot was: a velocity cut.
 * Without a ramp it's a plain cut; without an ease it ramps and then cuts straight to `scale`.
 */
function matchShare(punch: PhonePunchIn, frame: number, beatDurationFrames?: number): number {
  const { ramp, ease } = matchFrames(punch);
  const cut = punch.startFrame;
  if (frame < cut) return frame <= cut - ramp ? 0 : MATCH_RAMP_SHARE * ((frame - (cut - ramp)) / ramp) ** 3;
  if (ramp <= 0 || ease <= 0 || frame >= cut + ease) return 1;
  // The ramp arrives at 3·MATCH_RAMP_SHARE/ramp per frame; matchBlendedEase leaves at exact slopeAt0·easeShare/ease.
  const easeShare = Math.min(MATCH_EASE_MAX_SHARE, (MATCH_RAMP_SHARE * ease) / ramp);
  const slopeAt0 = (3 * MATCH_RAMP_SHARE * ease) / (ramp * easeShare);
  const w = (frame - cut) / ease;
  const cruise = beatDurationFrames !== undefined && cut + ease >= beatDurationFrames - 1;
  return 1 - easeShare * (1 - matchBlendedEase(w, slopeAt0, undefined, cruise));
}

export interface ResolvedPunchInFraming {
  scale: number;
  focusX: number;
  focusY: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

/** Resolves effective punch-in scale, focus, and 3D hero tilt for a format (`formats[formatId]` → top-level → defaults). */
export function resolvePunchInForFormat(punch: PhonePunchIn, formatId?: FormatId): ResolvedPunchInFraming {
  const ov = formatId ? punch.formats?.[formatId] : undefined;
  return {
    scale: ov?.scale ?? punch.scale,
    focusX: ov?.focusX ?? punch.focusX ?? 0.5,
    focusY: ov?.focusY ?? punch.focusY ?? 0.24,
    yawDeg: ov?.yawDeg ?? punch.yawDeg ?? 0,
    pitchDeg: ov?.pitchDeg ?? punch.pitchDeg ?? 0,
    rollDeg: ov?.rollDeg ?? punch.rollDeg ?? 0,
  };
}

/** True if this punch-in has any zoom or 3D tilt across the given format (or any format when omitted). */
export function punchInHasEffect(punch: PhonePunchIn | undefined, formatId?: FormatId): boolean {
  if (!punch) return false;
  if (formatId) {
    const r = resolvePunchInForFormat(punch, formatId);
    return r.scale !== 1 || r.yawDeg !== 0 || r.pitchDeg !== 0 || r.rollDeg !== 0;
  }
  if (punch.scale !== 1 || (punch.yawDeg ?? 0) !== 0 || (punch.pitchDeg ?? 0) !== 0 || (punch.rollDeg ?? 0) !== 0) {
    return true;
  }
  if (!punch.formats) return false;
  return Object.values(punch.formats).some(
    (ov) => !!ov && ((ov.scale !== undefined && ov.scale !== 1) || (ov.yawDeg ?? 0) !== 0 || (ov.pitchDeg ?? 0) !== 0 || (ov.rollDeg ?? 0) !== 0),
  );
}

function punchInZoom(
  punch: PhonePunchIn,
  frame: number,
  targetScale: number,
  beatDurationFrames?: number,
): { scale: number; progress: number } {
  const mode = punchInMode(punch);
  switch (mode) {
    case 'cut':
      return frame >= punch.startFrame ? { scale: targetScale, progress: 1 } : { scale: 1, progress: 0 };
    case 'zoom': {
      const eased = zoomPunchInProgress(punch, frame, beatDurationFrames);
      return { scale: 1 + (targetScale - 1) * eased, progress: eased };
    }
    case 'match': {
      const share = matchShare(punch, frame, beatDurationFrames);
      return { scale: share === 1 ? targetScale : Math.exp(share * Math.log(targetScale)), progress: share };
    }
    default: {
      const unhandled: never = mode;
      throw new Error(`Unknown punch-in mode: ${String(unhandled)}`);
    }
  }
}

/**
 * Deterministic punch-in zoom state as a pure continuous function of beat-relative (possibly fractional) `frame`
 * (apart from the cut of a cut or match punch-in). Scales the phone around `(focusX, focusY)`, so the reader's focal
 * point stays in place through the zoom. A match ramp instead pushes the wide shot in around the phone's center, and
 * its cut is what reframes onto the focus.
 */
export function phonePunchIn(beat: PhoneBeat, frame: number, restRect: Rect, formatId?: FormatId): PhonePunchInState {
  const punch = beat.punchIn;
  if (!punch) {
    return { scale: 1, offsetX: 0, offsetY: 0, progress: 0 };
  }
  const resolved = resolvePunchInForFormat(punch, formatId);
  if (resolved.scale === 1) {
    return { scale: 1, offsetX: 0, offsetY: 0, progress: 0 };
  }

  const zoom = punchInZoom(punch, frame, resolved.scale, beat.durationFrames);
  if (zoom.progress <= 0) return { scale: 1, offsetX: 0, offsetY: 0, progress: 0 };

  const scale = zoom.scale;
  if (punchInMode(punch) === 'match' && frame < punch.startFrame) return { scale, offsetX: 0, offsetY: 0, progress: zoom.progress };
  // Keep `(focusX, focusY)` pinned in viewport coordinates as the phone scales around it:
  //   deltaCenter = (0.5 - focus) * restSize * (scale - 1)
  const offsetX = (0.5 - resolved.focusX) * restRect.width * (scale - 1);
  const offsetY = (0.5 - resolved.focusY) * restRect.height * (scale - 1);

  return {
    scale,
    offsetX: Math.abs(offsetX) < 1e-9 ? 0 : offsetX + 0,
    offsetY: Math.abs(offsetY) < 1e-9 ? 0 : offsetY + 0,
    progress: zoom.progress,
  };
}
