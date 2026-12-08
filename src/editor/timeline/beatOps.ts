import { newId } from '../../engine/defaults';
import type { Project } from '../../engine/schema';
import { getTimeline, resolvedBeat, seek, update } from '../actions';
import { beatConversationId, beatName, duplicateBeat, makeBeat, splitBeat, type BeatType } from '../model/beats';
import { copyBeatStrings } from '../model/edit';
import { getState, setState, toast } from '../store';

function seekToBeat(beatId: string): void {
  const p = getState().project;
  const rb = p ? resolvedBeat(p, beatId) : undefined;
  if (rb) seek(rb.start);
}

export function addBeat(type: BeatType): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const { beat, conversation } = makeBeat(project, type, s.selection.conversationId);
  const selIndex = project.beats.findIndex((b) => b.id === s.selection.beatId);
  const at = selIndex >= 0 ? selIndex + 1 : project.beats.length;
  update(
    (d) => {
      if (conversation) d.conversations.push(conversation);
      d.beats.splice(at, 0, beat);
    },
    { select: { beatId: beat.id, conversationId: conversation?.id ?? beatConversationId(beat) ?? s.selection.conversationId, lineId: undefined } },
  );
  setState({ playing: false });
  seekToBeat(beat.id);
}

export function duplicateBeatById(beatId: string): void {
  const project = getState().project;
  if (!project) return;
  const index = project.beats.findIndex((b) => b.id === beatId);
  if (index < 0) return;
  const copyId = newId('beat');
  update(
    (d) => {
      d.beats.splice(index + 1, 0, duplicateBeat(d, d.beats[index], copyId));
    },
    { select: { beatId: copyId } },
  );
  seekToBeat(copyId);
}

export function deleteBeatById(beatId: string): void {
  const project = getState().project;
  if (!project) return;
  const index = project.beats.findIndex((b) => b.id === beatId);
  if (index < 0) return;
  const name = beatName(project.beats[index]);
  const neighbor = project.beats[index + 1] ?? project.beats[index - 1];
  update(
    (d) => {
      d.beats.splice(index, 1);
      copyBeatStrings(d, beatId, null);
    },
    { select: { beatId: neighbor?.id, lineId: undefined } },
  );
  toast(`Deleted “${name}”. ⌘Z to undo.`, 'info');
}

export function moveBeat(beatId: string, toIndex: number): void {
  const project = getState().project;
  if (!project) return;
  const from = project.beats.findIndex((b) => b.id === beatId);
  if (from < 0) return;
  const target = Math.max(0, Math.min(project.beats.length - 1, toIndex));
  if (target === from) return;
  update((d) => {
    const [b] = d.beats.splice(from, 1);
    d.beats.splice(target, 0, b);
  });
}

/** The clip under the playhead and the frame inside it to cut at, when the playhead is strictly inside one. */
export function splitPoint(project: Project, frame: number): { beatId: string; cut: number } | null {
  const rb = getTimeline(project).beats.find((b) => frame > b.start && frame < b.end);
  return rb ? { beatId: rb.beat.id, cut: frame - rb.start } : null;
}

/** Cuts the clip under the playhead in two (⌘K) and selects the second half, ready to reframe. */
export function splitAtPlayhead(onlyBeatId?: string): void {
  const s = getState();
  if (!s.project) return;
  const at = splitPoint(s.project, s.frame);
  if (!at || (onlyBeatId && at.beatId !== onlyBeatId)) {
    toast('Put the playhead inside a clip to split it.', 'info');
    return;
  }
  const secondId = newId('beat');
  const beat = s.project.beats.find((b) => b.id === at.beatId);
  setState({ playing: false });
  update((d) => void splitBeat(d, at.beatId, at.cut, secondId), {
    select: { beatId: secondId, conversationId: (beat && beatConversationId(beat)) ?? s.selection.conversationId, lineId: undefined },
  });
}

export function setBeatEnabled(beatId: string, enabled: boolean): void {
  update((d) => {
    const b = d.beats.find((x) => x.id === beatId);
    if (b) b.enabled = enabled;
  });
}
