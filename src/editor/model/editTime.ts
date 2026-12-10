import type { Beat, Project } from '../../engine/schema';
import type { ResolvedBeat, Timeline } from '../../engine/timeline';

/**
 * Timeline geometry in pixels. Every beat is drawn in project order; enabled beats are proportional to their
 * duration, disabled ones collapse to a fixed-width stub. Sequence time (what plays and renders) skips disabled beats.
 */
export const STUB_PX = 24;

export interface EditBeat {
  beat: Beat;
  index: number;
  left: number;
  width: number;
  resolved?: ResolvedBeat;
}

export interface EditLayout {
  beats: EditBeat[];
  /** content width including padding */
  width: number;
  ppf: number;
  pad: number;
  /** End frame of the last enabled beat (before any trailing device-overlay tail). */
  beatsEndFrame: number;
  /** X coordinate where beats end (and any trailing device-overlay tail begins). */
  beatsEndX: number;
  /** Total timeline duration in frames (includes trailing device overlays). */
  durationFrames: number;
}

export function fitPpf(project: Project, timeline: Timeline, viewWidth: number, pad: number, stubPx = STUB_PX): number {
  const disabled = project.beats.length - timeline.beats.length;
  return Math.max(0.05, (viewWidth - pad * 2 - disabled * stubPx) / Math.max(1, timeline.durationFrames));
}

export function buildEditLayout(project: Project, timeline: Timeline, opts: { ppf: number; pad: number; stubPx?: number }): EditLayout {
  const stub = opts.stubPx ?? STUB_PX;
  const byId = new Map(timeline.beats.map((rb) => [rb.beat.id, rb]));
  let x = opts.pad;
  const beats = project.beats.map((beat, index) => {
    const resolved = byId.get(beat.id);
    const width = resolved ? (resolved.end - resolved.start) * opts.ppf : stub;
    const eb: EditBeat = { beat, index, left: x, width, resolved };
    x += width;
    return eb;
  });
  const beatsEndFrame = timeline.beats.length > 0 ? timeline.beats[timeline.beats.length - 1]!.end : 0;
  const beatsEndX = x;
  const tailFrames = Math.max(0, timeline.durationFrames - beatsEndFrame);
  x += tailFrames * opts.ppf;
  return { beats, width: x + opts.pad, ppf: opts.ppf, pad: opts.pad, beatsEndFrame, beatsEndX, durationFrames: timeline.durationFrames };
}

/** Sequence frame → x (left edge of the frame). Past the end → end of the last enabled beat (plus any trailing tail). */
export function seqToX(layout: EditLayout, frame: number): number {
  if (frame < 0) return layout.pad;
  for (const eb of layout.beats) {
    const rb = eb.resolved;
    if (!rb) continue;
    if (frame >= rb.start && frame < rb.end) return eb.left + (frame - rb.start) * layout.ppf;
  }
  const extra = Math.max(0, frame - layout.beatsEndFrame);
  return layout.beatsEndX + extra * layout.ppf;
}

/** x → sequence frame. Inside a disabled stub snaps to the next enabled beat (else the previous one's last frame). */
export function xToSeq(layout: EditLayout, x: number): number | null {
  const enabled = layout.beats.filter((b) => b.resolved);
  if (enabled.length === 0 && layout.durationFrames <= 0) return null;
  const minX = layout.beats[0]?.left ?? layout.pad;
  const maxX = Math.max(minX, layout.width - layout.pad - 0.001);
  const cx = Math.max(minX, Math.min(maxX, x));
  if (cx >= layout.beatsEndX && layout.durationFrames > layout.beatsEndFrame) {
    const f = layout.beatsEndFrame + Math.floor((cx - layout.beatsEndX) / layout.ppf);
    return Math.min(layout.durationFrames - 1, f);
  }
  if (enabled.length === 0) return null;
  const last = layout.beats[layout.beats.length - 1]!;
  const eb = layout.beats.find((b) => cx >= b.left && cx < b.left + b.width) ?? last;
  if (eb.resolved) {
    const f = eb.resolved.start + Math.floor((cx - eb.left) / layout.ppf);
    return Math.min(eb.resolved.end - 1, f);
  }
  const next = enabled.find((b) => b.index > eb.index);
  if (next?.resolved) return next.resolved.start;
  const prev = [...enabled].reverse().find((b) => b.index < eb.index);
  return prev?.resolved ? prev.resolved.end - 1 : null;
}

/** Picks a ruler step (frames) so labelled ticks are at least `minPx` apart. */
export function rulerStep(fps: number, pxPerFrame: number, minPx = 64): { major: number; minor: number } {
  const candidates = [1, 2, 5, 10, fps / 2, fps, fps * 2, fps * 5, fps * 10, fps * 30, fps * 60].filter((c) => Number.isInteger(c));
  const major = candidates.find((c) => c * pxPerFrame >= minPx) ?? candidates[candidates.length - 1];
  const minor = candidates.find((c) => c < major && major % c === 0 && c * pxPerFrame >= 10) ?? major;
  return { major, minor };
}
