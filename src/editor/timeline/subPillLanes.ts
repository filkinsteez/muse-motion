import { resolvePunchInForFormat } from '../../compositions/device/motion';
import type { TransitionPhase } from '../../compositions/transitions/lensWarp';
import type { FormatId, Phone3DKeyframePose, PhoneMove, PhonePunchIn } from '../../engine/schema';
import type { EditBeat } from '../model/editTime';
import { hasActiveBeatTransition, transitionPillDurations } from '../model/transitions';
import type { LaneItem } from './lanes';

/** Lane ids for the compact pills under a beat or device clip; unique across the whole timeline. */
export const subPillId = {
  entrance: (ownerId: string) => `entrance:${ownerId}`,
  punchIn: (ownerId: string) => `punch-in:${ownerId}`,
  pose: (ownerId: string, poseId: string) => `pose:${ownerId}:${poseId}`,
  transition: (beatId: string, phase: TransitionPhase) => `transition-${phase}:${beatId}`,
};

/** A phone beat or device overlay: anything that draws entrance / punch-in / pose pills. */
export interface SubPillOwner {
  id: string;
  durationFrames: number;
  entrance: PhoneMove;
  punchIn?: PhonePunchIn;
  poses?: Phone3DKeyframePose[];
}

/** Point markers draw a label after the tick; estimate its width so labels never sit on a neighbour. */
function pointLabelWidth(label: string, fontPx: number): number {
  return 4 + label.length * fontPx * 0.6 + 12;
}

function rangeExtent(startFrame: number, durationFrames: number, dur: number, leftBase: number, ppf: number, minW: number) {
  const start = Math.max(0, Math.min(dur - 1, startFrame));
  const len = Math.max(1, Math.min(dur - start, durationFrames));
  const left = leftBase + start * ppf;
  return { left, right: left + Math.max(minW, len * ppf) };
}

/** Mirrors the geometry of the entrance, punch-in and pose pills drawn for one owner. */
export function ownerSubPillItems(owner: SubPillOwner, leftBase: number, ppf: number, formatId: FormatId): LaneItem[] {
  const dur = Math.max(1, owner.durationFrames);
  const items: LaneItem[] = [];
  const { entrance, punchIn } = owner;
  const inStart = Math.min(dur, entrance.startFrame);
  if (entrance.direction !== 'none' && Math.min(dur - inStart, entrance.durationFrames) > 0) {
    items.push({ id: subPillId.entrance(owner.id), ...rangeExtent(entrance.startFrame, entrance.durationFrames, dur, leftBase, ppf, 10) });
  }
  if (punchIn) {
    const mode = punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom');
    if (mode === 'zoom') {
      items.push({ id: subPillId.punchIn(owner.id), ...rangeExtent(punchIn.startFrame, punchIn.durationFrames, dur, leftBase, ppf, 10) });
    } else {
      const zoom = `${Math.round(resolvePunchInForFormat(punchIn, formatId).scale * 100)}%`;
      const left = leftBase + Math.max(0, Math.min(dur - 1, punchIn.startFrame)) * ppf - 1;
      const label = `${mode === 'match' ? 'Match' : 'Cut'} · ${zoom}`;
      items.push({ id: subPillId.punchIn(owner.id), left, right: left + pointLabelWidth(label, 9.5) });
    }
  }
  for (const pose of owner.poses ?? []) {
    if (pose.durationFrames <= 0) {
      const left = leftBase + Math.max(0, Math.min(dur - 1, pose.startFrame)) * ppf - 1;
      items.push({ id: subPillId.pose(owner.id, pose.id), left, right: left + pointLabelWidth('Pose', 9) });
    } else {
      items.push({ id: subPillId.pose(owner.id, pose.id), ...rangeExtent(pose.startFrame, pose.durationFrames, dur, leftBase, ppf, 18) });
    }
  }
  return items;
}

/** Mirrors the head/tail transition pills drawn for one beat. */
export function transitionPillItems(eb: EditBeat, ppf: number): LaneItem[] {
  if (!eb.resolved || !hasActiveBeatTransition(eb.beat)) return [];
  const { inFrames, outFrames } = transitionPillDurations(eb.beat);
  const maxWidth = Math.max(2, eb.width - 1);
  const widthOf = (frames: number) => Math.max(10, Math.min(maxWidth, frames * ppf));
  const items: LaneItem[] = [];
  if (inFrames > 0) {
    items.push({ id: subPillId.transition(eb.beat.id, 'in'), left: eb.left, right: eb.left + widthOf(inFrames) });
  }
  if (outFrames > 0) {
    const width = widthOf(outFrames);
    const left = eb.left + Math.max(0, maxWidth - width);
    items.push({ id: subPillId.transition(eb.beat.id, 'out'), left, right: left + width });
  }
  return items;
}
