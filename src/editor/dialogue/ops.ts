import { newId } from '../../engine/defaults';
import { autoTime, minReadFrames } from '../../engine/readingTime';
import type { Line, Project } from '../../engine/schema';
import { update } from '../actions';
import { findDisplay } from '../model/beats';
import { effectiveTiming, findConversation, isBaseLocale, overrideText, pruneLineOverrides, setText, setTiming } from '../model/edit';
import { getState, toast } from '../store';

function conv(d: Project, id: string) {
  return d.conversations.find((c) => c.id === id);
}

/** Frames available to a conversation in the beat that displays it (relative to its start). */
export function conversationSpan(project: Project, conversationId: string, preferBeatId?: string): number | undefined {
  const display = findDisplay(project, conversationId, preferBeatId);
  return display ? Math.max(1, display.beat.durationFrames - display.offset) : undefined;
}

export function addLine(conversationId: string, afterLineId?: string): void {
  const s = getState();
  const project = s.project;
  const c = project && findConversation(project, conversationId);
  if (!project || !c) return;
  const index = afterLineId ? c.lines.findIndex((l) => l.id === afterLineId) : c.lines.length - 1;
  const prev = index >= 0 ? c.lines[index] : undefined;
  const speakers = c.participants.length ? c.participants : project.participants.map((p) => p.id);
  const speaker = prev ? speakers.find((p) => p !== prev.speaker) ?? prev.speaker : speakers[0];
  if (!speaker) {
    toast('Add a participant first', 'error');
    return;
  }
  let inFrame = 0;
  if (prev) {
    const t = effectiveTiming(project, s.locale, prev);
    const text = overrideText(project, s.locale, prev.id) ?? prev.text;
    inFrame = t.inFrame + Math.max(minReadFrames(text, s.locale, project.fps, project.readingSpeed), project.fps);
  }
  const line: Line = { id: newId('line'), speaker, text: '', inFrame };
  update(
    (d) => {
      const target = conv(d, conversationId);
      if (target) target.lines.splice(index + 1, 0, line);
    },
    { select: { conversationId, lineId: line.id } },
  );
}

export function duplicateLine(conversationId: string, lineId: string): void {
  const id = newId('line');
  update(
    (d) => {
      const c = conv(d, conversationId);
      const i = c?.lines.findIndex((l) => l.id === lineId) ?? -1;
      if (!c || i < 0) return;
      c.lines.splice(i + 1, 0, { ...structuredClone(c.lines[i]), id });
      for (const o of Object.values(d.locales)) {
        if (o.text?.[lineId] !== undefined) o.text[id] = o.text[lineId];
        if (o.timing?.[lineId]) o.timing[id] = { ...o.timing[lineId] };
      }
    },
    { select: { conversationId, lineId: id } },
  );
}

export function deleteLine(conversationId: string, lineId: string): void {
  const project = getState().project;
  const c = project && findConversation(project, conversationId);
  const i = c?.lines.findIndex((l) => l.id === lineId) ?? -1;
  if (!c || i < 0) return;
  const next = c.lines[i + 1] ?? c.lines[i - 1];
  update(
    (d) => {
      const target = conv(d, conversationId);
      if (!target) return;
      target.lines = target.lines.filter((l) => l.id !== lineId);
      pruneLineOverrides(d, [lineId]);
    },
    { select: { lineId: next?.id } },
  );
}

export function moveLine(conversationId: string, lineId: string, dir: -1 | 1): void {
  update((d) => {
    const c = conv(d, conversationId);
    const i = c?.lines.findIndex((l) => l.id === lineId) ?? -1;
    const j = i + dir;
    if (!c || i < 0 || j < 0 || j >= c.lines.length) return;
    [c.lines[i], c.lines[j]] = [c.lines[j], c.lines[i]];
  });
}

/** Retime every line from reading speed (writes locale overrides outside the base locale). */
export function autoTimeConversation(conversationId: string, opts: { key?: string; startFrame?: number } = {}): void {
  const s = getState();
  const project = s.project;
  const c = project && findConversation(project, conversationId);
  if (!project || !c || c.lines.length === 0) return;
  const locale = s.locale;
  const lines = c.lines.map((l) => ({ speaker: l.speaker, text: overrideText(project, locale, l.id) ?? l.text }));
  const first = opts.startFrame ?? effectiveTiming(project, locale, c.lines[0]).inFrame;
  const times = autoTime(lines, {
    fps: project.fps,
    locale,
    speed: project.readingSpeed,
    startFrame: first,
    beatDuration: conversationSpan(project, conversationId, s.selection.beatId),
  });
  const changed = update(
    (d) => {
      times.forEach((t, i) => setTiming(d, locale, conversationId, c.lines[i].id, t));
    },
    { key: opts.key },
  );
  const where = isBaseLocale(project, locale) ? '' : ` (${locale})`;
  toast(changed ? `Auto-timed ${times.length} line${times.length === 1 ? '' : 's'}${where}` : 'Timing unchanged', 'success');
}

export interface PastedLine {
  speaker: string;
  text: string;
}

/** Base locale: replace or append lines. Other locales: write text overrides onto existing lines in order. */
export function applyPastedScript(conversationId: string, rows: PastedLine[], mode: 'replace' | 'append' | 'translate', retime: boolean): void {
  const s = getState();
  const project = s.project;
  const c = project && findConversation(project, conversationId);
  if (!project || !c || rows.length === 0) return;
  const locale = s.locale;
  // paste + auto-time land as a single undo step
  const key = `paste:${conversationId}:${Date.now()}`;
  const firstIn = c.lines.length ? effectiveTiming(project, locale, c.lines[0]).inFrame : Math.round(project.readingSpeed.leadSeconds * project.fps);

  if (mode === 'translate') {
    const n = Math.min(rows.length, c.lines.length);
    update(
      (d) => {
        for (let i = 0; i < n; i++) setText(d, locale, conversationId, c.lines[i].id, rows[i].text);
      },
      { key },
    );
    if (rows.length > c.lines.length) toast(`${rows.length - c.lines.length} extra line${rows.length - c.lines.length === 1 ? '' : 's'} ignored`, 'info', 5000);
  } else {
    const created: Line[] = rows.map((r) => ({ id: newId('line'), speaker: r.speaker, text: r.text, inFrame: 0 }));
    const removed = mode === 'replace' ? c.lines.map((l) => l.id) : [];
    update(
      (d) => {
        const target = conv(d, conversationId);
        if (!target) return;
        const startAfter = mode === 'append' && target.lines.length ? target.lines[target.lines.length - 1].inFrame + project.fps : firstIn;
        created.forEach((l, i) => (l.inFrame = startAfter + i * project.fps * 2));
        target.lines = mode === 'replace' ? created : [...target.lines, ...created];
        pruneLineOverrides(d, removed);
        for (const r of rows) if (!target.participants.includes(r.speaker)) target.participants.push(r.speaker);
      },
      { select: { conversationId, lineId: created[0]?.id }, key },
    );
  }
  if (retime) autoTimeConversation(conversationId, { key, startFrame: mode === 'append' ? undefined : firstIn });
  else toast(`Pasted ${rows.length} line${rows.length === 1 ? '' : 's'}`, 'success');
}
