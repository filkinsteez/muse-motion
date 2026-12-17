import type { Frame, PhoneBeat, ScreenState } from '../../engine/schema';

/** Index of the active screen state: the latest atFrame <= frame (ties go to the later entry), else -1. */
export function activeScreenIndex(states: readonly ScreenState[], frame: Frame): number {
  let active = -1;
  states.forEach((state, index) => {
    if (state.atFrame > frame) return;
    if (active < 0 || state.atFrame >= (states[active]?.atFrame ?? -Infinity)) active = index;
  });
  return active;
}

/** Screen clock: beat frame relative to screenStartFrame. Negative before the screen action starts. */
export function screenClock(beat: PhoneBeat, frame: Frame): Frame {
  return frame - beat.screenStartFrame;
}

/** Source frame of a screen recording; holds its first frame until the clock starts, scaled by optional playbackRate. */
export function videoSourceFrame(state: Extract<ScreenState, { kind: 'video' }>, clock: Frame): Frame {
  const rate = state.playbackRate && state.playbackRate > 0 ? state.playbackRate : 1;
  return Math.round(Math.max(0, clock) * rate) + (state.trimInFrame ?? 0);
}

/** Thread clock handed to ConversationHistory; may be negative. */
export function threadFrame(state: Extract<ScreenState, { kind: 'thread' }>, clock: Frame): Frame {
  return clock - (state.conversationStart ?? 0);
}
