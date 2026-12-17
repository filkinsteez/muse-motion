import { activeScreenIndex } from '../../src/compositions/screens/screenState';
import { chatTimeline, perspectiveKind } from '../../src/compositions/thread/museChat/timeline';
import type { BeatTransition, Locale, PhoneBeat, Project } from '../../src/engine/schema';
import { deviceOverlayAsPhoneBeat, isWordmarkRevealCard, resolveLines, type Timeline } from '../../src/engine/timeline';

export interface Section {
  beatId: string;
  role: 'opening' | 'request' | 'dialogue' | 'payoff' | 'closing' | 'wordmark';
  start: number;
  end: number;
  transitionIn: number;
  transitionOut: number;
  reveal: number;
}

export interface Message {
  beatId: string;
  lineId: string;
  kind: 'incoming' | 'send' | 'exchange' | 'confirmation';
  frame: number;
}

export interface Cues {
  sections: Section[];
  messages: Message[];
}

function transitionFrames(transition?: BeatTransition): number {
  return transition && transition.kind !== 'none' ? transition.durationFrames : 0;
}

function phoneMessages(project: Project, beat: PhoneBeat, start: number, locale: Locale, payoff: boolean): Message[] {
  const messages: Message[] = [];
  const owner = project.participants.find(p => p.id === beat.owner);
  beat.screen.forEach((screen, index) => {
    if (screen.kind !== 'thread') return;
    const lines = resolveLines(project, screen.conversation, locale, 0, Number.MAX_SAFE_INTEGER);
    const hasUser = lines.some(line => line.speaker.kind === 'user');
    const chat = lines.map(line => ({
      inFrame: line.inFrame,
      typing: line.typing,
      kind: perspectiveKind(line, beat.owner, owner, hasUser),
    }));
    const rows = screen.template === 'museChat' ? chatTimeline(chat, project.fps, screen).rows : undefined;
    const zero = beat.screenStartFrame + (screen.conversationStart ?? 0);
    lines.forEach((line, i) => {
      const appear = rows?.[i].appear ?? line.inFrame;
      const local = zero + appear;
      if (!line.text.trim() || local < 0 || local >= beat.durationFrames || appear >= line.outFrame) return;
      if (activeScreenIndex(beat.screen, local) !== index) return;
      const kind = chat[i].kind === 'user' ? 'send' : payoff ? 'confirmation' : 'incoming';
      messages.push({ beatId: beat.id, lineId: line.id, kind, frame: start + local });
    });
  });
  return messages;
}

/** All positions are absolute project frames, even for partial exports. */
export function scoreCues(project: Project, timeline: Timeline, locale: Locale): Cues {
  const sections: Section[] = [];
  const messages: Message[] = [];
  let hadDialogue = false;
  for (const { beat, start, end } of timeline.beats) {
    if (end <= start) continue;
    let role: Section['role'];
    if (beat.type === 'card') {
      role = isWordmarkRevealCard(beat) ? 'wordmark' : start === 0 ? 'opening' : 'closing';
    } else if (beat.type === 'phone') {
      role = hadDialogue ? 'payoff' : 'request';
      messages.push(...phoneMessages(project, beat, start, locale, hadDialogue));
    } else {
      role = 'dialogue';
      hadDialogue = true;
      const lines = resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, end - start);
      for (const line of lines) {
        if (!line.text.trim() || line.inFrame < 0 || line.inFrame >= line.outFrame || start + line.inFrame >= end) continue;
        messages.push({ beatId: beat.id, lineId: line.id, frame: start + line.inFrame, kind: 'exchange' });
      }
    }
    sections.push({
      beatId: beat.id, role, start, end,
      transitionIn: transitionFrames(beat.inTransition),
      transitionOut: transitionFrames(beat.outTransition),
      reveal: start + (beat.type === 'card' ? Math.max(0, beat.revealStartFrame ?? 0) : 0),
    });
  }
  for (const { overlay, start } of timeline.deviceOverlays) {
    messages.push(...phoneMessages(project, deviceOverlayAsPhoneBeat(overlay), start, locale, false));
  }
  return { sections, messages: messages.sort((a, b) => a.frame - b.frame) };
}
