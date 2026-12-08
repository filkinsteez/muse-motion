import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../engine/defaults';
import type { Project } from '../engine/schema';
import { beginPointerGesture, commitBoundary, endPointerGesture, redo, undo, update } from './actions';
import { HISTORY_LIMIT, record, redo as redoStep, sameContent, seal, undo as undoStep, type EditContext, type History } from './history';
import { setText, setTiming } from './model/edit';
import { fieldOwnsHistory, startSession, trackInput } from './shortcuts';
import { getState, setState } from './store';

function project(): Project {
  const p = createEmptyProject('History');
  p.participants = [
    { id: 'a', kind: 'agent', displayName: 'Jollybot', ownerLabel: 'Your Muse', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    { id: 'b', kind: 'agent', displayName: 'Nomos', ownerLabel: "Dan's Muse", color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
  ];
  p.conversations = [
    {
      id: 'c1',
      variant: 'agent-agent',
      participants: ['a', 'b'],
      lines: [
        { id: 'l1', speaker: 'a', text: 'Can Dan cover pickup?', inFrame: 5 },
        { id: 'l2', speaker: 'b', text: 'Yes, Dan can do it.', inFrame: 55 },
      ],
    },
  ];
  p.locales['ja-JP'] = { text: { l2: 'はい、ダンが行けます。' }, timing: {}, participants: {}, strings: {} };
  p.beats = [{ id: 's1', type: 'scene', durationFrames: 168, plateLayout: {}, conversation: 'c1', characterZones: [] }];
  return p;
}

const ctx = (lineId?: string, locale = 'en-US'): EditContext => ({ selection: { conversationId: 'c1', lineId }, locale, format: '9x16' });

function edited(p: Project, fn: (d: Project) => void): Project {
  const d = structuredClone(p);
  fn(d);
  return d;
}

describe('history (pure)', () => {
  const p0 = project();
  const p1 = edited(p0, (d) => (d.conversations[0].lines[1].text = 'Yes'));
  const p2 = edited(p1, (d) => (d.conversations[0].lines[1].text = 'Yes, he can'));
  const empty: History = { past: [], future: [] };

  it('records a step and clears the redo stack', () => {
    const h = record({ past: [], future: [{ before: p1, after: p2, contextBefore: ctx(), contextAfter: ctx() }] }, { before: p0, after: p1, contextBefore: ctx('l2'), contextAfter: ctx('l2') });
    expect(h.past).toHaveLength(1);
    expect(h.future).toEqual([]);
    expect(h.open).toBeUndefined();
  });

  it('merges edits with the open token into one step, keeping the first before-state', () => {
    let h = record(empty, { before: p0, after: p1, contextBefore: ctx('l1'), contextAfter: ctx('l2') }, 'key:text');
    h = record(h, { before: p1, after: p2, contextBefore: ctx('l2'), contextAfter: ctx('l2') }, 'key:text');
    expect(h.past).toHaveLength(1);
    expect(h.past[0].before).toBe(p0);
    expect(h.past[0].after).toBe(p2);
    expect(h.past[0].contextBefore.selection.lineId).toBe('l1');
    expect(h.open).toBe('key:text');
  });

  it('starts a new step for a different token, no token, or after seal()', () => {
    const first = record(empty, { before: p0, after: p1, contextBefore: ctx(), contextAfter: ctx() }, 'key:a');
    expect(record(first, { before: p1, after: p2, contextBefore: ctx(), contextAfter: ctx() }, 'key:b').past).toHaveLength(2);
    expect(record(first, { before: p1, after: p2, contextBefore: ctx(), contextAfter: ctx() }).past).toHaveLength(2);
    expect(record(seal(first), { before: p1, after: p2, contextBefore: ctx(), contextAfter: ctx() }, 'key:a').past).toHaveLength(2);
  });

  it('drops a merged step that ends where it started (typed, then deleted)', () => {
    let h = record({ past: [{ before: p1, after: p2, contextBefore: ctx(), contextAfter: ctx() }], future: [] }, { before: p2, after: p0, contextBefore: ctx(), contextAfter: ctx() }, 'pointer:1');
    h = record(h, { before: p0, after: { ...p2, revision: 9 }, contextBefore: ctx(), contextAfter: ctx() }, 'pointer:1');
    expect(h.past).toHaveLength(1);
    expect(h.open).toBeUndefined();
  });

  it('undo and redo move steps between stacks and return the right project and context', () => {
    const h = record(empty, { before: p0, after: p1, contextBefore: ctx('l1'), contextAfter: ctx('l2', 'ja-JP') });
    const u = undoStep(h)!;
    expect(u.project).toBe(p0);
    expect(u.context.selection.lineId).toBe('l1');
    expect(u.history.past).toHaveLength(0);
    expect(u.history.future).toHaveLength(1);
    const r = redoStep(u.history)!;
    expect(r.project).toBe(p1);
    expect(r.context).toEqual(ctx('l2', 'ja-JP'));
    expect(r.history.past).toHaveLength(1);
    expect(undoStep(empty)).toBeNull();
    expect(redoStep(empty)).toBeNull();
  });

  it(`keeps at most ${HISTORY_LIMIT} steps`, () => {
    let h: History = empty;
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = record(h, { before: p0, after: p1, contextBefore: ctx(), contextAfter: ctx() });
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });

  it('compares content without revision/updatedAt', () => {
    expect(sameContent(p0, { ...p0, revision: 42, updatedAt: 'later' })).toBe(true);
    expect(sameContent(p0, p1)).toBe(false);
  });
});

describe('editor undo/redo', () => {
  const text = (i: number) => getState().project!.conversations[0].lines[i].text;
  const inFrame = (i: number) => getState().project!.conversations[0].lines[i].inFrame;

  beforeEach(() => {
    commitBoundary();
    endPointerGesture();
    setState({ project: project(), projectKey: 'history', past: [], future: [], selection: { conversationId: 'c1', lineId: 'l1' }, locale: 'en-US', format: '9x16', frame: 0 });
  });

  it('every edit is undoable and redoable', () => {
    update((d) => setText(d, 'en-US', 'c1', 'l2', 'Sure.'));
    expect(text(1)).toBe('Sure.');
    undo();
    expect(text(1)).toBe('Yes, Dan can do it.');
    redo();
    expect(text(1)).toBe('Sure.');
  });

  it('typing in one field is one step however slowly it happens, until focus moves', () => {
    for (const t of ['Y', 'Ye', 'Yes', 'Yes!']) update((d) => setText(d, 'en-US', 'c1', 'l2', t), { key: 'text:l2' });
    expect(getState().past).toHaveLength(1);
    commitBoundary();
    update((d) => setText(d, 'en-US', 'c1', 'l2', 'Yes!!'), { key: 'text:l2' });
    expect(getState().past).toHaveLength(2);
    undo();
    undo();
    expect(text(1)).toBe('Yes, Dan can do it.');
  });

  it('a pointer drag is one step even across different keys; release ends it', () => {
    beginPointerGesture();
    for (const f of [60, 70, 80]) update((d) => setTiming(d, 'en-US', 'c1', 'l2', { inFrame: f }));
    endPointerGesture();
    update((d) => setTiming(d, 'en-US', 'c1', 'l2', { inFrame: 90 }));
    expect(getState().past).toHaveLength(2);
    undo();
    expect(inFrame(1)).toBe(80);
    undo();
    expect(inFrame(1)).toBe(55);
  });

  it('a drag that returns to the start leaves no step', () => {
    beginPointerGesture();
    update((d) => setTiming(d, 'en-US', 'c1', 'l2', { inFrame: 70 }));
    update((d) => setTiming(d, 'en-US', 'c1', 'l2', { inFrame: 55 }));
    endPointerGesture();
    expect(getState().past).toHaveLength(0);
  });

  it('undo restores the selection, locale and format the edit was made in; redo the state after it', () => {
    setState({ selection: { conversationId: 'c1', lineId: 'l2' }, locale: 'ja-JP', format: '16x9' });
    update((d) => setText(d, 'ja-JP', 'c1', 'l2', 'はい。'), { select: { lineId: 'l2' } });
    setState({ selection: { conversationId: 'c1', lineId: 'l1' }, locale: 'en-US', format: '9x16' });
    undo();
    let s = getState();
    expect(s.project!.locales['ja-JP'].text.l2).toBe('はい、ダンが行けます。');
    expect([s.selection.lineId, s.locale, s.format]).toEqual(['l2', 'ja-JP', '16x9']);
    setState({ selection: { conversationId: 'c1', lineId: 'l1' }, locale: 'en-US' });
    redo();
    s = getState();
    expect(s.project!.locales['ja-JP'].text.l2).toBe('はい。');
    expect([s.selection.lineId, s.locale]).toEqual(['l2', 'ja-JP']);
  });

  it('selects an added line on redo, the previous line on undo, and keeps revision/updatedAt from disk', () => {
    update((d) => d.conversations[0].lines.push({ id: 'l3', speaker: 'a', text: 'Done.', inFrame: 103 }), { select: { lineId: 'l3' } });
    setState({ project: { ...getState().project!, revision: 7, updatedAt: 'saved' } });
    undo();
    expect(getState().selection.lineId).toBe('l1');
    redo();
    expect(getState().selection.lineId).toBe('l3');
    undo();
    const s = getState();
    expect(s.project!.conversations[0].lines).toHaveLength(2);
    expect([s.project!.revision, s.project!.updatedAt]).toEqual([7, 'saved']);
  });
});

describe('⌘Z inside a text field', () => {
  it('belongs to the field while it holds its own typing', () => {
    let s = startSession('Yes');
    expect(fieldOwnsHistory(s, 'Yes', false)).toBe(false);
    s = trackInput(s, 'insertText', 'Yes!');
    expect(fieldOwnsHistory(s, 'Yes!', false)).toBe(true);
    expect(fieldOwnsHistory(s, 'Yes!', true)).toBe(false);
    s = trackInput(s, 'historyUndo', 'Yes');
    expect(fieldOwnsHistory(s, 'Yes', false)).toBe(false);
    expect(fieldOwnsHistory(s, 'Yes', true)).toBe(true);
    s = trackInput(s, 'historyRedo', 'Yes!');
    expect(fieldOwnsHistory(s, 'Yes!', true)).toBe(false);
  });

  it('goes to the project once code has changed the value (e.g. an arrow-key nudge)', () => {
    const s = trackInput(startSession('55'), 'insertText', '60');
    expect(fieldOwnsHistory(s, '61', false)).toBe(false);
  });
});
