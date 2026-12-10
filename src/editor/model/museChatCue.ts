import { chatTimeline, type ChatIntro, type ChatTimeline, type ChatTiming } from '../../compositions/thread/museChat/timeline';
import type { Beat, Locale, PhoneBeat, Project, ScreenState } from '../../engine/schema';
import { resolveLines, type ResolvedLine } from '../../engine/timeline';

export type MuseChatThreadScreen = Extract<ScreenState, { kind: 'thread' }>;

export interface ResolvedMuseChatTiming {
  timeline: ChatTimeline;
  /** Beat-relative frame where thread clock 0 lands (`screenStartFrame + conversationStart`). */
  offset: number;
  lines: ResolvedLine[];
}

export interface MuseChatCueVisual {
  /** Beat-relative start frame of the cue bar (`typeStart` for the typed intro line). */
  startFrame: number;
  /** Beat-relative end frame (`museChat` rows hold until beat end, ignoring stale `outFrame`). */
  endFrame: number;
  /** Beat-relative frame when typing finishes (present only when typed with `typeSeconds > 0`). */
  typingEndFrame?: number;
  /** Beat-relative frame when the typed message sends into the chat list. */
  sendFrame?: number;
  /** True when this line is the thread's typed composer intro line. */
  isTypedIntro: boolean;
}

export type TypingPreviewParam = 'typeSeconds' | 'typeVariation' | 'typeSeed' | 'sendPauseSeconds';

/** Finds the `museChat` thread screen displaying `conversationId` on a phone beat, if any. */
export function findMuseChatThread(
  beat: Beat,
  conversationId: string,
  stateIndex?: number,
): { state: MuseChatThreadScreen; index: number } | undefined {
  if (beat.type !== 'phone') return undefined;
  if (stateIndex !== undefined) {
    const state = beat.screen[stateIndex];
    if (state?.kind === 'thread' && state.template === 'museChat' && state.conversation === conversationId) {
      return { state, index: stateIndex };
    }
    return undefined;
  }
  for (let i = 0; i < beat.screen.length; i++) {
    const state = beat.screen[i];
    if (state?.kind === 'thread' && state.template === 'museChat' && state.conversation === conversationId) {
      return { state, index: i };
    }
  }
  return undefined;
}

/** Resolves `chatTimeline` in thread-clock space together with the beat-relative clock offset. */
export function resolveMuseChatTiming(
  project: Project,
  beat: PhoneBeat,
  state: MuseChatThreadScreen,
  locale: Locale,
  timingOverride?: ChatTiming,
): ResolvedMuseChatTiming {
  const lines = resolveLines(project, state.conversation, locale, 0, beat.durationFrames);
  const timeline = chatTimeline(
    lines.map((l) => ({ inFrame: l.inFrame, typing: l.typing, kind: l.speaker.kind })),
    project.fps,
    {
      typeSeconds: timingOverride?.typeSeconds ?? state.typeSeconds,
      sendPauseSeconds: timingOverride?.sendPauseSeconds ?? state.sendPauseSeconds,
    },
  );
  const offset = beat.screenStartFrame + (state.conversationStart ?? 0);
  return { timeline, offset, lines };
}

/**
 * Beat-relative timeline span for a `museChat` line.
 * `MuseChat` ignores `outFrame` (sent rows always hold until beat end), and a typed user line
 * occupies `[typeStart, send]` in the composer before holding as a sent bubble through beat end.
 */
export function museChatCueVisual(
  beat: PhoneBeat,
  timeline: ChatTimeline,
  lineIndex: number,
  offset: number,
  fallbackInFrame: number,
): MuseChatCueVisual {
  const dur = beat.durationFrames;
  const { intro } = timeline;
  if (intro && intro.lineIndex === lineIndex) {
    const typeStart = offset + intro.typeStart;
    const typeEnd = offset + intro.typeEnd;
    const send = offset + intro.send;
    const hasTyping = typeEnd > typeStart;
    return {
      startFrame: typeStart,
      endFrame: Math.max(dur, send),
      typingEndFrame: hasTyping ? typeEnd : undefined,
      sendFrame: hasTyping ? send : undefined,
      isTypedIntro: true,
    };
  }
  return {
    startFrame: fallbackInFrame,
    endFrame: dur,
    isTypedIntro: false,
  };
}

/**
 * Returns a beat-relative preview frame to seek to when scrubbing a `museChat` typing control,
 * or `null` if the playhead is already inside that control's active visible range.
 */
export function computeTypingPreviewTarget(
  currentBeatRelFrame: number,
  beatDuration: number,
  stateAtFrame: number,
  intro: ChatIntro | null,
  offset: number,
  param: TypingPreviewParam,
): number | null {
  if (!intro || beatDuration <= 0) return null;

  const minRel = Math.max(0, Math.min(beatDuration - 1, stateAtFrame));
  const maxRel = Math.max(minRel, beatDuration - 1);
  const clampBeat = (f: number) => Math.max(minRel, Math.min(maxRel, Math.round(f)));

  const typeStartRel = offset + intro.typeStart;
  const typeEndRel = offset + intro.typeEnd;
  const sendRel = offset + intro.send;

  if (typeEndRel <= typeStartRel) {
    // Untyped (typeSeconds === 0): visible from sendRel through beat end.
    const winStart = clampBeat(sendRel);
    if (currentBeatRelFrame >= winStart && currentBeatRelFrame <= maxRel) return null;
    return winStart;
  }

  switch (param) {
    case 'typeVariation':
    case 'typeSeed': {
      // Variation/seed only visibly changes characters strictly inside the typing span (first char is
      // fixed at typeStart, and all chars are already visible by typeEnd).
      const rawStart = typeEndRel - typeStartRel >= 2 ? typeStartRel + 1 : typeStartRel;
      const rawEnd = typeEndRel - typeStartRel >= 2 ? typeEndRel - 1 : typeEndRel;
      const winStart = clampBeat(rawStart);
      const winEnd = Math.max(winStart, clampBeat(rawEnd));
      if (currentBeatRelFrame >= winStart && currentBeatRelFrame <= winEnd) return null;
      return clampBeat((typeStartRel + typeEndRel) / 2);
    }
    case 'typeSeconds': {
      const winStart = clampBeat(typeStartRel);
      const winEnd = Math.max(winStart, clampBeat(sendRel));
      if (currentBeatRelFrame >= winStart && currentBeatRelFrame <= winEnd) return null;
      return clampBeat((typeStartRel + typeEndRel) / 2);
    }
    case 'sendPauseSeconds': {
      const winStart = clampBeat(typeStartRel);
      const winEnd = Math.max(winStart, clampBeat(sendRel));
      if (currentBeatRelFrame >= winStart && currentBeatRelFrame <= winEnd) return null;
      if (sendRel > typeEndRel) {
        return clampBeat(typeEndRel + Math.floor((sendRel - typeEndRel) / 2));
      }
      return clampBeat(sendRel);
    }
    default: {
      const never: never = param;
      throw new Error(`Unknown typing preview param: ${String(never)}`);
    }
  }
}
