import type { DeviceOverlay } from '../../engine/schema';

/** The edge of a phone clip a trim or retime drags. */
export type ClipEdge = 'in' | 'out';

/** The group boundary that holds still while a retime scales everything else around it. */
export type RetimeAnchor = 'start' | 'end';

/** Retime limits for the edge gesture and the Timing dial: 10% … 400% of the current timing. */
export const MIN_RETIME = 0.1;
export const MAX_RETIME = 4;

interface Span {
  startFrame: number;
  durationFrames: number;
}

/** Earliest start and latest end of the clips. */
export function groupSpan(clips: readonly Span[]): { start: number; end: number } {
  return {
    start: Math.min(...clips.map((c) => c.startFrame)),
    end: Math.max(...clips.map((c) => c.startFrame + c.durationFrames)),
  };
}

/** Keeps a clip-relative span on the clip: it starts on a clip frame, ranges keep ≥ 1 frame, points (0 frames) stay points. */
function clampSpan(span: Span, dur: number): void {
  span.startFrame = Math.max(0, Math.min(dur - 1, span.startFrame));
  if (span.durationFrames > 0) span.durationFrames = Math.max(1, Math.min(dur - span.startFrame, span.durationFrames));
}

/** Keeps a clip's entrance, exit, punch-in and pose pills inside its duration, never inverted. */
export function clampPillsToClip(o: DeviceOverlay): void {
  const dur = Math.max(1, o.durationFrames);
  clampSpan(o.entrance, dur);
  if (o.exit) clampSpan(o.exit, dur);
  if (o.punchIn) clampSpan(o.punchIn, dur);
  for (const pose of o.poses ?? []) clampSpan(pose, dur);
}

/** Clamps a shared edge trim so every clip keeps at least one frame and none starts before frame 0. */
export function clampGroupTrim(clips: readonly Span[], edge: ClipEdge, df: number): number {
  if (clips.length === 0) return 0;
  const shortest = Math.min(...clips.map((c) => c.durationFrames));
  switch (edge) {
    case 'in':
      return Math.max(-Math.min(...clips.map((c) => c.startFrame)), Math.min(shortest - 1, df));
    case 'out':
      return Math.max(1 - shortest, df);
    default: {
      const unhandled: never = edge;
      throw new Error(`Unknown clip edge: ${String(unhandled)}`);
    }
  }
}

/**
 * `base` trimmed by `df` frames at `edge`. Pills stay on the clip's own clock (the exit keeps its distance from the
 * end) and are clamped inside the new duration.
 */
export function trimClip(base: DeviceOverlay, edge: ClipEdge, df: number): DeviceOverlay {
  const o = structuredClone(base);
  switch (edge) {
    case 'in':
      o.startFrame += df;
      o.durationFrames -= df;
      break;
    case 'out':
      o.durationFrames += df;
      break;
    default: {
      const unhandled: never = edge;
      throw new Error(`Unknown clip edge: ${String(unhandled)}`);
    }
  }
  if (o.exit) o.exit.startFrame += o.durationFrames - base.durationFrames;
  clampPillsToClip(o);
  return o;
}

/** Trims every clip by the same (clamped) number of frames at `edge`. */
export function trimClips(base: readonly DeviceOverlay[], edge: ClipEdge, df: number): { clips: DeviceOverlay[]; df: number } {
  const applied = clampGroupTrim(base, edge, df);
  return { clips: base.map((o) => trimClip(o, edge, applied)), df: applied };
}

/** Scales a clip-relative span by rounding both ends, so neighbouring spans stay adjacent. */
function scaleSpan(span: Span, factor: number): void {
  const start = Math.round(span.startFrame * factor);
  if (span.durationFrames > 0) span.durationFrames = Math.max(1, Math.round((span.startFrame + span.durationFrames) * factor) - start);
  span.startFrame = start;
}

/**
 * `base` retimed by `factor` around `anchorFrame` (the timeline frame that holds still): the clip's start and end, and
 * every clip-relative time (entrance, exit, punch-in, poses, screen cuts, screen clock start) scale together.
 */
export function retimeClip(base: DeviceOverlay, factor: number, anchorFrame: number): DeviceOverlay {
  const o = structuredClone(base);
  const onTimeline = (f: number) => anchorFrame + Math.round((f - anchorFrame) * factor);
  const local = (f: number) => Math.round(f * factor);
  o.startFrame = Math.max(0, onTimeline(base.startFrame));
  o.durationFrames = Math.max(1, onTimeline(base.startFrame + base.durationFrames) - o.startFrame);
  scaleSpan(o.entrance, factor);
  if (o.exit) scaleSpan(o.exit, factor);
  if (o.punchIn) {
    scaleSpan(o.punchIn, factor);
    if (o.punchIn.rampFrames !== undefined) o.punchIn.rampFrames = local(o.punchIn.rampFrames);
    if (o.punchIn.easeFrames !== undefined) o.punchIn.easeFrames = local(o.punchIn.easeFrames);
  }
  for (const pose of o.poses ?? []) scaleSpan(pose, factor);
  for (const screen of o.screen) screen.atFrame = local(screen.atFrame);
  o.screenStartFrame = local(o.screenStartFrame);
  clampPillsToClip(o);
  return o;
}

/** The timeline frame that holds still for `anchor`. */
export function retimeAnchorFrame(clips: readonly Span[], anchor: RetimeAnchor): number {
  const span = groupSpan(clips);
  switch (anchor) {
    case 'start':
      return span.start;
    case 'end':
      return span.end;
    default: {
      const unhandled: never = anchor;
      throw new Error(`Unknown retime anchor: ${String(unhandled)}`);
    }
  }
}

/** Limits a retime to MIN_RETIME…MAX_RETIME, and, when the group's end holds still, so it never stretches before frame 0. */
export function clampRetimeFactor(clips: readonly Span[], factor: number, anchor: RetimeAnchor): number {
  let max = MAX_RETIME;
  if (anchor === 'end') {
    const { start, end } = groupSpan(clips);
    if (end > start) max = Math.min(max, end / (end - start));
  }
  return Math.max(MIN_RETIME, Math.min(max, factor));
}

/** Dragging the out edge stretches from the group's start; dragging the in edge stretches from its end. */
export function retimeAnchorForEdge(edge: ClipEdge): RetimeAnchor {
  switch (edge) {
    case 'in':
      return 'end';
    case 'out':
      return 'start';
    default: {
      const unhandled: never = edge;
      throw new Error(`Unknown clip edge: ${String(unhandled)}`);
    }
  }
}

/** The retime factor that moves the dragged clip's `edge` by `df` frames, scaling around `retimeAnchorForEdge(edge)`. */
export function edgeRetimeFactor(clips: readonly Span[], dragged: Span, edge: ClipEdge, df: number): number {
  const { start, end } = groupSpan(clips);
  switch (edge) {
    case 'in': {
      const span = end - dragged.startFrame;
      return span > 0 ? (span - df) / span : 1;
    }
    case 'out': {
      const span = dragged.startFrame + dragged.durationFrames - start;
      return span > 0 ? (span + df) / span : 1;
    }
    default: {
      const unhandled: never = edge;
      throw new Error(`Unknown clip edge: ${String(unhandled)}`);
    }
  }
}

/** Retimes every clip by the same (clamped) factor around the group's `anchor`, keeping their staggered offsets scaled. */
export function retimeClips(
  base: readonly DeviceOverlay[],
  factor: number,
  anchor: RetimeAnchor,
): { clips: DeviceOverlay[]; factor: number } {
  if (base.length === 0) return { clips: [], factor: 1 };
  const applied = clampRetimeFactor(base, factor, anchor);
  const anchorFrame = retimeAnchorFrame(base, anchor);
  return { clips: base.map((o) => retimeClip(o, applied, anchorFrame)), factor: applied };
}

function writeSpan(target: Span | undefined, src: Span | undefined): void {
  if (!target || !src) return;
  target.startFrame = src.startFrame;
  target.durationFrames = src.durationFrames;
}

/** Copies only the timing a trim or retime rewrites from `src` onto `target`, leaving every other field alone. */
export function writeClipTiming(target: DeviceOverlay, src: DeviceOverlay): void {
  target.startFrame = src.startFrame;
  target.durationFrames = src.durationFrames;
  writeSpan(target.entrance, src.entrance);
  writeSpan(target.exit, src.exit);
  if (target.punchIn && src.punchIn) {
    writeSpan(target.punchIn, src.punchIn);
    if (src.punchIn.rampFrames !== undefined) target.punchIn.rampFrames = src.punchIn.rampFrames;
    if (src.punchIn.easeFrames !== undefined) target.punchIn.easeFrames = src.punchIn.easeFrames;
  }
  for (const pose of target.poses ?? []) writeSpan(pose, src.poses?.find((p) => p.id === pose.id));
  target.screen.forEach((screen, i) => {
    const from = src.screen[i];
    if (from) screen.atFrame = from.atFrame;
  });
  target.screenStartFrame = src.screenStartFrame;
}
