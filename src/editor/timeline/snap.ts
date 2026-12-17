import { subPillId, type SubPillOwner } from './subPillLanes';

/** How close (screen px) a dragged edge must come to an in/out point before Shift snaps it there. */
export const SNAP_PX = 8;

/** An in/out point a drag can snap to: the start or end of a beat, device clip or pill, the playhead, or frame 0. */
export interface SnapTarget {
  frame: number;
  /** The item the point belongs to (`beat:<id>`, `clip:<id>`, a sub-pill id, `playhead`, `origin`). */
  item: string;
  /** The beat or device clip whose clock the item lives on. */
  owner?: string;
  /** Vertical extent of the item in content pixels, for highlighting the target edge. */
  top: number;
  bottom: number;
}

export interface Snap {
  /** Frames to add to the drag so the nearest dragged edge lands on `target`. */
  delta: number;
  target: SnapTarget;
}

/** What a drag must not snap to: everything owned by the dragged clips / beats, or the dragged items themselves. */
export interface SnapExclude {
  owners?: readonly string[];
  items?: readonly string[];
}

export function snapTargetsExcluding(targets: readonly SnapTarget[], exclude: SnapExclude): SnapTarget[] {
  const owners = new Set(exclude.owners ?? []);
  const items = new Set(exclude.items ?? []);
  return targets.filter((t) => !items.has(t.item) && !(t.owner !== undefined && owners.has(t.owner)));
}

/** The snap that moves one of `edges` the least onto a target, if any lies within `thresholdPx` at `ppf` px per frame. */
export function findSnap(edges: readonly number[], targets: readonly SnapTarget[], ppf: number, thresholdPx = SNAP_PX): Snap | null {
  let best: Snap | null = null;
  for (const edge of edges) {
    for (const target of targets) {
      const delta = target.frame - edge;
      if (Math.abs(delta) * ppf > thresholdPx) continue;
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, target };
    }
  }
  return best;
}

/** Shift-snapping for one drag. */
export interface DragSnap {
  /**
   * The frame offset to apply for a raw pointer offset of `rawDf`: snapped onto the nearest in/out point of
   * `edgesAt(df)` while Shift is held. Releasing Shift keeps the item where it snapped and moves on freely from there.
   */
  apply(rawDf: number, shift: boolean, edgesAt: (df: number) => readonly number[]): number;
  /** Shift went up: hide the snap line now; the next move continues from the snapped position. */
  release(): void;
  end(): void;
}

export function createDragSnap(targets: readonly SnapTarget[], ppf: number, show: (snap: Snap | null) => void): DragSnap {
  let carry = 0;
  let held = 0;
  let shown: Snap | null = null;
  const display = (snap: Snap | null) => {
    if (snap?.target === shown?.target && snap?.delta === shown?.delta) return;
    shown = snap;
    show(snap);
  };
  return {
    apply(rawDf, shift, edgesAt) {
      if (!shift) {
        carry += held;
        held = 0;
        display(null);
        return rawDf + carry;
      }
      const df = rawDf + carry;
      const snap = findSnap(edgesAt(df), targets, ppf);
      held = snap?.delta ?? 0;
      display(snap);
      return df + held;
    },
    release() {
      display(null);
    },
    end() {
      display(null);
    },
  };
}

/**
 * Timeline frames of the edge(s) a pill drag moves after `df` frames, for a pill at `startFrame` / `durationFrames`
 * on a clip starting at `baseFrame` (a point pill has only its start).
 */
export function pillDragEdges(
  baseFrame: number,
  startFrame: number,
  durationFrames: number,
  mode: 'move' | 'in' | 'out',
  df: number,
): number[] {
  const start = baseFrame + startFrame + df;
  const end = start + durationFrames;
  switch (mode) {
    case 'move':
      return durationFrames > 0 ? [start, end] : [start];
    case 'in':
      return [start];
    case 'out':
      return [end];
    default: {
      const unhandled: never = mode;
      throw new Error(`Unknown pill drag mode: ${String(unhandled)}`);
    }
  }
}

function pillEdges(startFrame: number, durationFrames: number, dur: number, point: boolean): number[] {
  const start = Math.max(0, Math.min(dur - 1, startFrame));
  if (point) return [start];
  return [start, start + Math.max(1, Math.min(dur - start, durationFrames))];
}

/**
 * In/out points of the entrance, punch-in and pose pills drawn under one phone (as drawn: clamped to the clip),
 * on the timeline clock where the owner starts at `baseFrame`.
 */
export function ownerPillSnapTargets(owner: SubPillOwner, baseFrame: number, topOf: (item: string) => number, height: number): SnapTarget[] {
  const dur = Math.max(1, owner.durationFrames);
  const targets: SnapTarget[] = [];
  const add = (item: string, frames: number[]) => {
    const top = topOf(item);
    for (const f of frames) targets.push({ frame: baseFrame + f, item, owner: owner.id, top, bottom: top + height });
  };
  const { entrance, punchIn } = owner;
  if (entrance.direction !== 'none' && Math.min(dur - Math.min(dur, entrance.startFrame), entrance.durationFrames) > 0) {
    add(subPillId.entrance(owner.id), pillEdges(entrance.startFrame, entrance.durationFrames, dur, false));
  }
  if (punchIn) {
    const zoom = (punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom')) === 'zoom';
    add(subPillId.punchIn(owner.id), pillEdges(punchIn.startFrame, punchIn.durationFrames, dur, !zoom));
  }
  for (const pose of owner.poses ?? []) {
    add(subPillId.pose(owner.id, pose.id), pillEdges(pose.startFrame, pose.durationFrames, dur, pose.durationFrames <= 0));
  }
  return targets;
}
