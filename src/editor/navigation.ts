import { BUBBLE_REVEAL_FRAMES } from '../engine/defaults';
import { resolvedBeat, seek } from './actions';
import { findDisplay } from './model/beats';
import { effectiveTiming } from './model/edit';
import { findMuseChatThread } from './model/museChatCue';
import { getState, setState } from './store';

/** Seek so a line is fully revealed in the beat that shows it (prefers the selected beat). */
export function seekToLine(conversationId: string, lineId: string, onlyIfOutside = false): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const display = findDisplay(project, conversationId, s.selection.beatId);
  if (!display) return;
  const rb = resolvedBeat(project, display.beat.id);
  if (!rb) return;
  const line = project.conversations.find((c) => c.id === conversationId)?.lines.find((l) => l.id === lineId);
  if (!line) return;
  const t = effectiveTiming(project, s.locale, line);
  const isMuseChat = !!findMuseChatThread(display.beat, conversationId, display.stateIndex);
  const inAbs = Math.max(rb.start, rb.start + display.offset + t.inFrame);
  const outAbs = isMuseChat ? rb.end : rb.start + display.offset + (t.outFrame ?? display.beat.durationFrames - display.offset);
  if (onlyIfOutside && s.frame >= inAbs && s.frame < outAbs) return;
  const target = Math.min(inAbs + BUBBLE_REVEAL_FRAMES, Math.max(inAbs, outAbs - 1), rb.end - 1);
  setState({ playing: false });
  seek(target);
}
