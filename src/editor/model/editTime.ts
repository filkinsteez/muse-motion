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
  return { beats, width: x + opts.pad, ppf: opts.ppf, pad: opts.pad };
}

/** Sequence frame → x (left edge of the frame). Past the end → end of the last enabled beat. */
export function seqToX(layout: EditLayout, frame: number): number {
  let lastEnd = layout.pad;
  for (const eb of layout.beats) {
    const rb = eb.resolved;
    if (!rb) continue;
    if (frame >= rb.start && frame < rb.end) return eb.left + (frame - rb.start) * layout.ppf;
    lastEnd = eb.left + eb.width;
  }
  return lastEnd;
}

/** x → sequence frame. Inside a disabled stub snaps to the next enabled beat (else the previous one's last frame). */
export function xToSeq(layout: EditLayout, x: number): number | null {
  const enabled = layout.beats.filter((b) => b.resolved);
  if (enabled.length === 0) return null;
  const first = layout.beats[0];
  const last = layout.beats[layout.beats.length - 1];
  const cx = Math.max(first.left, Math.min(last.left + last.width - 0.001, x));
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
