import type { TransitionPhase } from '../../compositions/transitions/lensWarp';
import type { Beat, BeatTransition, TransitionDirection, TransitionKind } from '../../engine/schema';

export const MIN_TRANSITION_DURATION_FRAMES = 4;
export const MAX_TRANSITION_DURATION_FRAMES = 36;

interface TransitionSeed {
  direction: TransitionDirection;
  durationFrames: number;
  zoom: number;
  warp: number;
}

/** Smart per-beat-type & per-edge defaults seeded when turning a transition on from `Off`. */
export function defaultBeatTransition(
  beatType: Beat['type'],
  phase: TransitionPhase,
  kind: Exclude<TransitionKind, 'none'>,
): BeatTransition {
  let seed: TransitionSeed;
  switch (beatType) {
    case 'phone':
      switch (phase) {
        case 'in':
          // C¹ velocity-matched to scene out (-3·ln(1.95)/12 ≈ -0.1670 vs -3·ln(1.55)/8 ≈ -0.1643).
          seed = { direction: 'out', durationFrames: 12, zoom: 1.95, warp: 0.6 };
          break;
        case 'out':
          // C¹ velocity-matched to scene in (+3·ln(2.05)/12 ≈ +0.1795 vs +3·ln(1.62)/8 ≈ +0.1809).
          seed = { direction: 'in', durationFrames: 12, zoom: 2.05, warp: 0.65 };
          break;
        default: {
          const unhandled: never = phase;
          throw new Error(`Unknown transition phase: ${String(unhandled)}`);
        }
      }
      break;
    case 'scene':
      switch (phase) {
        case 'in':
          seed = { direction: 'in', durationFrames: 8, zoom: 1.62, warp: 0.65 };
          break;
        case 'out':
          seed = { direction: 'out', durationFrames: 8, zoom: 1.55, warp: 0.6 };
          break;
        default: {
          const unhandled: never = phase;
          throw new Error(`Unknown transition phase: ${String(unhandled)}`);
        }
      }
      break;
    case 'card':
      switch (phase) {
        case 'in':
          seed = { direction: 'in', durationFrames: 8, zoom: 1.55, warp: 0.55 };
          break;
        case 'out':
          seed = { direction: 'out', durationFrames: 8, zoom: 1.55, warp: 0.55 };
          break;
        default: {
          const unhandled: never = phase;
          throw new Error(`Unknown transition phase: ${String(unhandled)}`);
        }
      }
      break;
    default: {
      const unhandled: never = beatType;
      throw new Error(`Unknown beat type: ${String(unhandled)}`);
    }
  }

  switch (kind) {
    case 'velocity':
      return {
        kind: 'velocity',
        direction: seed.direction,
        durationFrames: seed.durationFrames,
        zoom: seed.zoom,
      };
    case 'lens-warp':
      return {
        kind: 'lens-warp',
        direction: seed.direction,
        durationFrames: seed.durationFrames,
        zoom: seed.zoom,
        warp: seed.warp,
      };
    default: {
      const unhandled: never = kind;
      throw new Error(`Unknown active transition kind: ${String(unhandled)}`);
    }
  }
}

export function isTransitionActive(transition: BeatTransition | undefined): transition is BeatTransition {
  return !!transition && transition.kind !== 'none' && transition.durationFrames > 0;
}

export function hasActiveBeatTransition(beat: Pick<Beat, 'inTransition' | 'outTransition'>): boolean {
  return isTransitionActive(beat.inTransition) || isTransitionActive(beat.outTransition);
}

/** Non-overlapping frame durations for rendering head/tail transition pills on the timeline. */
export function transitionPillDurations(
  beat: Pick<Beat, 'inTransition' | 'outTransition' | 'durationFrames'>,
): { inFrames: number; outFrames: number } {
  const dur = Math.max(0, beat.durationFrames);
  if (dur <= 0) return { inFrames: 0, outFrames: 0 };
  const rawIn = isTransitionActive(beat.inTransition) ? Math.min(dur, beat.inTransition.durationFrames) : 0;
  const rawOut = isTransitionActive(beat.outTransition) ? Math.min(dur, beat.outTransition.durationFrames) : 0;
  const total = rawIn + rawOut;
  if (total <= dur || total <= 0) return { inFrames: rawIn, outFrames: rawOut };
  const ratio = dur / total;
  return { inFrames: rawIn * ratio, outFrames: rawOut * ratio };
}

/** Responsive pill label that steps down cleanly with pill width so labels never truncate into ellipses. */
export function transitionPillLabel(
  kind: Exclude<TransitionKind, 'none'>,
  phase: TransitionPhase,
  widthPx: number,
): string | null {
  let full: string;
  let compact: string;
  let short: string;

  switch (kind) {
    case 'lens-warp':
      compact = 'Warp';
      short = 'W';
      switch (phase) {
        case 'in':
          full = 'Warp in';
          break;
        case 'out':
          full = 'Warp out';
          break;
        default: {
          const unhandled: never = phase;
          throw new Error(`Unknown transition phase: ${String(unhandled)}`);
        }
      }
      break;
    case 'velocity':
      compact = 'Vel';
      short = 'V';
      switch (phase) {
        case 'in':
          full = 'Vel in';
          break;
        case 'out':
          full = 'Vel out';
          break;
        default: {
          const unhandled: never = phase;
          throw new Error(`Unknown transition phase: ${String(unhandled)}`);
        }
      }
      break;
    default: {
      const unhandled: never = kind;
      throw new Error(`Unknown transition kind: ${String(unhandled)}`);
    }
  }

  if (widthPx >= 48) return full;
  if (widthPx >= 26) return compact;
  if (widthPx >= 14) return short;
  return null;
}

/**
 * Representative near-peak beat-relative frame inside a transition window
 * (`+2` from beat start for `inTransition`, `-3` from beat end for `outTransition`, clamped inside active bounds).
 */
export function transitionPreviewBeatFrame(
  beatDurationFrames: number,
  phase: TransitionPhase,
  effectiveDurationFrames: number,
): number {
  const maxRel = Math.max(0, beatDurationFrames - 1);
  const dur = Math.max(1, Math.min(beatDurationFrames, effectiveDurationFrames));
  switch (phase) {
    case 'in': {
      const maxActive = Math.max(0, Math.min(maxRel, Math.ceil(dur) - 1));
      return Math.min(maxActive, 2);
    }
    case 'out': {
      const outStart = beatDurationFrames - dur;
      const minActive = Math.min(maxRel, Math.floor(outStart) + 1);
      return Math.max(minActive, Math.min(maxRel, beatDurationFrames - 3));
    }
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

/**
 * Returns a beat-relative target frame to seek to when scrubbing a transition control, or `null` if
 * `relFrame` is already inside the transition's active window.
 */
export function computeTransitionPreviewTarget(
  relFrame: number,
  beatDurationFrames: number,
  phase: TransitionPhase,
  effectiveDurationFrames: number,
): number | null {
  if (beatDurationFrames <= 0 || effectiveDurationFrames <= 0) return null;
  const dur = Math.min(beatDurationFrames, effectiveDurationFrames);
  switch (phase) {
    case 'in': {
      const inWindow = relFrame >= 0 && relFrame < dur;
      return inWindow ? null : transitionPreviewBeatFrame(beatDurationFrames, 'in', dur);
    }
    case 'out': {
      const outStart = beatDurationFrames - dur;
      const inWindow = relFrame > outStart && relFrame < beatDurationFrames;
      return inWindow ? null : transitionPreviewBeatFrame(beatDurationFrames, 'out', dur);
    }
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}
