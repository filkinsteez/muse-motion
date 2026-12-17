import { COLLABORATOR_STEP_IDS, type CollaboratorStepId } from '../../compositions/space/figmaSkiTripCollaborators/steps';
import type { SpaceFlowCue } from '../../engine/schema';

/** Upserts one step's tap frame (integer, >= 0), keeping cues in step order and any authored `durationFrames`. */
export function setFlowCue(flow: readonly SpaceFlowCue[] | undefined, id: CollaboratorStepId, atFrame: number): SpaceFlowCue[] {
  const prev = flow?.find((c) => c.id === id);
  const cue: SpaceFlowCue = { ...prev, id, atFrame: Math.max(0, Math.round(atFrame)) };
  return [...(flow ?? []).filter((c) => c.id !== id), cue].sort(
    (a, b) => COLLABORATOR_STEP_IDS.indexOf(a.id) - COLLABORATOR_STEP_IDS.indexOf(b.id),
  );
}
