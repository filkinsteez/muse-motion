// The taps of the Figma 170:1800 → 59:25760 "Weekend Ski Trip" collaborator flow, in order. Each id keys one
// `flow` cue on a figma-ski-trip-collaborators space screen state.
export const COLLABORATOR_STEP_IDS = ['more', 'invite', 'picker', 'select', 'send', 'permissions', 'edit', 'done'] as const;
export type CollaboratorStepId = (typeof COLLABORATOR_STEP_IDS)[number];

export const COLLABORATOR_STEP_LABELS: Record<CollaboratorStepId, string> = {
  more: 'Tap •••',
  invite: 'Invite collaborators',
  picker: 'Open picker',
  select: 'Check Jay',
  send: 'Send invite',
  permissions: 'Open permissions',
  edit: 'Pick Can edit',
  done: 'Close menu',
};

export function isCollaboratorStepId(value: unknown): value is CollaboratorStepId {
  return typeof value === 'string' && (COLLABORATOR_STEP_IDS as readonly string[]).includes(value);
}
