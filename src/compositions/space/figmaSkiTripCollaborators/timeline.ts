import { EASINGS } from '../../../engine/easing.js';
import type { SpaceFlowCue } from '../../../engine/schema.js';
import { span } from '../familyHub/timeline.js';
import { COLLABORATOR_STEP_IDS, type CollaboratorStepId } from './steps.js';

// Figma 170:1800 → 59:25760 ("Weekend Ski Trip" collaborator flow). Every step is a tap: `atFrame` is the space-clock
// frame the finger lands, the UI answers on release PRESS_FRAMES later, and the step's transition then runs for
// `durationFrames`. Defaults are 24 fps frames; a screen state's `flow` cues override them per step.
export const COLLABORATOR_STEP_DEFAULTS: Record<CollaboratorStepId, { atFrame: number; durationFrames: number }> = {
  more: { atFrame: 24, durationFrames: 18 },
  invite: { atFrame: 68, durationFrames: 20 },
  picker: { atFrame: 112, durationFrames: 32 },
  select: { atFrame: 168, durationFrames: 24 },
  send: { atFrame: 218, durationFrames: 30 },
  permissions: { atFrame: 272, durationFrames: 20 },
  edit: { atFrame: 310, durationFrames: 14 },
  done: { atFrame: 334, durationFrames: 16 },
};

/** Touch-down to release; the UI answers on release. */
export const PRESS_FRAMES = 4;
const PRESS_IN_FRAMES = 4;
const PRESS_OUT_FRAMES = 8;

// 'done' closes the menu on its own, so it has no touch.
const TAPLESS: readonly CollaboratorStepId[] = ['done'];

export interface CollaboratorStep {
  id: CollaboratorStepId;
  at: number; // touch-down
  start: number; // transition start
  duration: number;
}

export type CollaboratorSteps = Record<CollaboratorStepId, CollaboratorStep>;

export function resolveCollaboratorSteps(flow: readonly SpaceFlowCue[] | undefined, fps: number): CollaboratorSteps {
  const scale = fps / 24;
  const out = {} as CollaboratorSteps;
  for (const id of COLLABORATOR_STEP_IDS) {
    const cue = flow?.find((c) => c.id === id);
    const fallback = COLLABORATOR_STEP_DEFAULTS[id];
    const at = cue?.atFrame ?? Math.round(fallback.atFrame * scale);
    const duration = Math.max(1, cue?.durationFrames ?? Math.round(fallback.durationFrames * scale));
    const lead = TAPLESS.includes(id) ? 0 : Math.round(PRESS_FRAMES * scale);
    out[id] = { id, at, start: at + lead, duration };
  }
  return out;
}

/** Space-clock frame at which the last step has settled. */
export function figmaSkiTripCollaboratorsEndFrame(fps: number, flow?: readonly SpaceFlowCue[]): number {
  const steps = resolveCollaboratorSteps(flow, fps);
  return Math.max(...COLLABORATOR_STEP_IDS.map((id) => steps[id].start + steps[id].duration));
}

// Figma animates every transition in this flow with a critically damped spring (mass 1, stiffness 400, damping 40,
// so ζ = 1: no overshoot). `rate` is ω·T over the step's duration, and the first `ramp` of the step ramps time in
// quadratically so the sheet accelerates from rest instead of leaping on its first frame.
export interface SpringShape {
  rate: number;
  ramp: number;
}
export const SHEET_SPRING: SpringShape = { rate: 8, ramp: 0.22 };
// The picker's full-height rise plays under a held camera, where the default spring's peak
// (3.3× the average speed, a fifth of the way in) reads as a lurch. A longer run-up keeps the critically damped
// settle but holds the peak to ~2.5× the average, reached ~40% of the way in.
export const GENTLE_SPRING: SpringShape = { rate: 7, ramp: 0.5 };

/** 0 → 1 critically damped spring with zero velocity at both ends; monotonic and C¹ for any fractional t. */
export function sheetSpring(t: number, shape: SpringShape = SHEET_SPRING): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const { rate, ramp } = shape;
  const warped = t < ramp ? (t * t) / (2 * ramp) : t - ramp / 2;
  const x = (rate * warped) / (1 - ramp / 2);
  return (1 - (1 + x) * Math.exp(-x)) / (1 - (1 + rate) * Math.exp(-rate));
}

function springOver(frame: number, from: number, to: number, shape?: SpringShape): number {
  return sheetSpring(span(frame, from, to), shape);
}

/** Touch feedback: presses in over 4 frames from touch-down, holds until release, then lets go over 8 frames. */
export function pressAmount(frame: number, at: number, fps: number, hold = false): number {
  const scale = fps / 24;
  const down = EASINGS.easeInOutSine(span(frame, at, at + PRESS_IN_FRAMES * scale));
  if (hold) return down;
  const release = at + PRESS_FRAMES * scale;
  return down * (1 - EASINGS.easeInOutCubic(span(frame, release, release + PRESS_OUT_FRAMES * scale)));
}

export interface CollaboratorFlowProgress {
  pressMore: number;
  pressInvite: number; // the row stays highlighted until the sheet morphs away from it
  pressPicker: number;
  pressSelect: number;
  pressSend: number;
  pressPermissions: number;
  pressEdit: number;
  actionSheet: number; // ••• → action sheet presents
  inviteSheet: number; // action sheet morphs into the invite explainer
  picker: number; // full-height collaborator picker presents
  select: number; // Jay checked: chip slides in, Invite enables
  pickerDismiss: number; // picker slides away after Invite
  collaborators: number; // "2 Collaborators" sheet presents
  menu: number; // permissions menu grows out of Jay's ••• button
  menuFade: number; // labels resolve as the panel reaches its full size
  edit: number; // check crossfades from "Can view" to "Can edit code"
  menuClose: number;
  role: number; // "Can view" → "Can edit"
}

export function collaboratorFlowProgress(frame: number, steps: CollaboratorSteps, fps: number): CollaboratorFlowProgress {
  const { more, invite, picker, select, send, permissions, edit, done } = steps;
  const end = (s: CollaboratorStep) => s.start + s.duration;
  const menu = EASINGS.easeOutCubic(span(frame, permissions.start, end(permissions)));
  return {
    pressMore: pressAmount(frame, more.at, fps),
    pressInvite: pressAmount(frame, invite.at, fps, true),
    pressPicker: pressAmount(frame, picker.at, fps),
    pressSelect: pressAmount(frame, select.at, fps),
    pressSend: pressAmount(frame, send.at, fps),
    pressPermissions: pressAmount(frame, permissions.at, fps),
    pressEdit: pressAmount(frame, edit.at, fps),
    actionSheet: springOver(frame, more.start, end(more)),
    inviteSheet: springOver(frame, invite.start, end(invite)),
    picker: springOver(frame, picker.start, end(picker), GENTLE_SPRING),
    select: springOver(frame, select.start, end(select)),
    // The picker drops away while the collaborators sheet rises over it, so the screen is never bare. It falls the
    // full screen height, so it leaves on a sine ease whose speed builds steadily rather than the spring's sharp knee.
    pickerDismiss: EASINGS.easeInOutSine(span(frame, send.start, send.start + send.duration * 0.8)),
    collaborators: springOver(frame, send.start, end(send)),
    menu,
    menuFade: EASINGS.easeInOutSine(span(menu, 0.52, 0.96)),
    edit: springOver(frame, edit.start, end(edit)),
    menuClose: springOver(frame, done.start, done.start + done.duration * 0.7),
    role: EASINGS.easeInOutCubic(span(frame, done.start + done.duration * 0.3, end(done))),
  };
}

/** The finished flow (Figma 59:25760): "2 Collaborators" with Jay able to edit. */
export function collaboratorFlowFinished(): CollaboratorFlowProgress {
  return {
    pressMore: 0,
    pressInvite: 1,
    pressPicker: 0,
    pressSelect: 0,
    pressSend: 0,
    pressPermissions: 0,
    pressEdit: 0,
    actionSheet: 1,
    inviteSheet: 1,
    picker: 1,
    select: 1,
    pickerDismiss: 1,
    collaborators: 1,
    menu: 1,
    menuFade: 1,
    edit: 1,
    menuClose: 1,
    role: 1,
  };
}
