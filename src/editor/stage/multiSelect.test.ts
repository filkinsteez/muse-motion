import { beforeEach, describe, expect, it } from 'vitest';
import type { BubbleBox } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import type { Project } from '../../engine/schema';
import {
  beginPointerGesture,
  canNudgeSelectedBubbles,
  commitBoundary,
  endPointerGesture,
  nudgeSelectedBubbles,
  redo,
  select,
  setSelectedLines,
  toggleLineSelection,
  undo,
  update,
} from '../actions';
import { moveLines, resetLinePositions } from '../model/edit';
import { getState, setState } from '../store';
import {
  computeBoundingRect,
  computeGroupMoveUpdates,
  resolvedBubbleRect,
  resolveSelectedBubbleStarts,
  toggleIdInSelection,
} from './multiSelect';

function makeProject(): Project {
  const p = createEmptyProject('MultiSelect');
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
        { id: 'l1', speaker: 'a', text: 'First line', inFrame: 0, positions: { '16x9': { x: 100, y: 120 } } },
        { id: 'l2', speaker: 'b', text: 'Second line', inFrame: 12, positions: { '9x16': { x: 400, y: 500 } } },
        { id: 'l3', speaker: 'a', text: 'Third line', inFrame: 24 },
      ],
    },
    {
      id: 'c2',
      variant: 'agent-user',
      participants: ['a', 'b'],
      lines: [
        { id: 'p_l1', speaker: 'a', text: 'Phone line 1', inFrame: 0 },
        { id: 'p_l2', speaker: 'b', text: 'Phone line 2', inFrame: 20 },
      ],
    },
  ];
  p.beats = [
    {
      id: 'p1',
      type: 'phone',
      durationFrames: 96,
      device: { kind: 'placeholder' },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
      layout: {},
      screen: [{ kind: 'thread', atFrame: 0, conversation: 'c2', template: 'museChat' }],
      screenStartFrame: 12,
      background: { kind: 'transparent' },
    },
    { id: 's1', type: 'scene', durationFrames: 168, plateLayout: {}, conversation: 'c1', characterZones: [] },
  ];
  return p;
}

const SAMPLE_BOXES: BubbleBox[] = [
  { beatId: 's1', lineId: 'l1', speaker: 'a', rect: { x: 80, y: 240, width: 320, height: 90 }, visibleFrom: 96, visibleTo: 264 },
  { beatId: 's1', lineId: 'l2', speaker: 'b', rect: { x: 400, y: 500, width: 300, height: 84 }, visibleFrom: 108, visibleTo: 264 },
  { beatId: 's1', lineId: 'l3', speaker: 'a', rect: { x: 120, y: 720, width: 280, height: 88 }, visibleFrom: 120, visibleTo: 264 },
];

describe('multiSelect pure helpers', () => {
  it('toggles ids in and out of selection while preserving order', () => {
    expect(toggleIdInSelection([], 'l1')).toEqual(['l1']);
    expect(toggleIdInSelection(['l1'], 'l2')).toEqual(['l1', 'l2']);
    expect(toggleIdInSelection(['l1', 'l2', 'l3'], 'l2')).toEqual(['l1', 'l3']);
    expect(toggleIdInSelection(['l1'], 'l1')).toEqual([]);
  });

  it('prefers explicit manual positions over debounced measured rects', () => {
    const p = makeProject();
    const l1 = p.conversations[0].lines[0];
    const l2 = p.conversations[0].lines[1];
    expect(resolvedBubbleRect(l1, '9x16', SAMPLE_BOXES[0].rect)).toEqual({ x: 80, y: 240, width: 320, height: 90 });
    expect(resolvedBubbleRect(l2, '9x16', { x: 999, y: 999, width: 300, height: 84 })).toEqual({ x: 400, y: 500, width: 300, height: 84 });
  });

  it('computes tight bounding boxes and group move deltas', () => {
    expect(computeBoundingRect([])).toBeNull();
    const bounds = computeBoundingRect([SAMPLE_BOXES[0].rect, SAMPLE_BOXES[1].rect]);
    expect(bounds).toEqual({ x: 80, y: 240, width: 620, height: 344 });

    const p = makeProject();
    const starts = resolveSelectedBubbleStarts(p, 's1', 'c1', '9x16', ['l1', 'l2', 'l3'], SAMPLE_BOXES);
    expect(starts.map((s) => [s.lineId, s.x, s.y])).toEqual([
      ['l1', 80, 240],
      ['l2', 400, 500],
      ['l3', 120, 720],
    ]);
    expect(computeGroupMoveUpdates(starts, 25, -15)).toEqual([
      { lineId: 'l1', x: 105, y: 225 },
      { lineId: 'l2', x: 425, y: 485 },
      { lineId: 'l3', x: 145, y: 705 },
    ]);
  });
});

describe('batch position edits (moveLines & resetLinePositions)', () => {
  it('updates multiple lines in one format without touching other formats', () => {
    const p = makeProject();
    moveLines(p, 'c1', '9x16', [
      { lineId: 'l1', x: 110.4, y: 260.6 },
      { lineId: 'l3', x: 150, y: 740 },
    ]);
    expect(p.conversations[0].lines[0].positions).toEqual({
      '16x9': { x: 100, y: 120 },
      '9x16': { x: 110, y: 261 },
    });
    expect(p.conversations[0].lines[1].positions).toEqual({ '9x16': { x: 400, y: 500 } });
    expect(p.conversations[0].lines[2].positions).toEqual({ '9x16': { x: 150, y: 740 } });
  });

  it('resets positions for selected lines in one format and prunes empty maps', () => {
    const p = makeProject();
    moveLines(p, 'c1', '9x16', [
      { lineId: 'l1', x: 110, y: 260 },
      { lineId: 'l2', x: 410, y: 510 },
      { lineId: 'l3', x: 150, y: 740 },
    ]);
    resetLinePositions(p, 'c1', '9x16', ['l1', 'l2']);
    // l1 keeps its 16x9 override; l2 has its positions map deleted cleanly; l3 is untouched
    expect(p.conversations[0].lines[0].positions).toEqual({ '16x9': { x: 100, y: 120 } });
    expect(p.conversations[0].lines[1].positions).toBeUndefined();
    expect(p.conversations[0].lines[2].positions).toEqual({ '9x16': { x: 150, y: 740 } });
  });
});

describe('multi-bubble selection state, group drag undo, and keyboard nudge', () => {
  beforeEach(() => {
    commitBoundary();
    endPointerGesture();
    setState({
      project: makeProject(),
      projectKey: 'multi',
      past: [],
      future: [],
      selection: { beatId: 's1', conversationId: 'c1' },
      selectedLineIds: [],
      locale: 'en-US',
      format: '9x16',
      frame: 130,
      bubbleBoxes: SAMPLE_BOXES,
    });
  });

  it('supports Shift-click toggling, narrowing, beat switch reset, and clearing gracefully', () => {
    // Single click selects l1
    select({ beatId: 's1', conversationId: 'c1', lineId: 'l1' });
    expect(getState().selectedLineIds).toEqual(['l1']);
    expect(getState().selection.lineId).toBe('l1');

    // Shift-click adds l2 and l3
    toggleLineSelection('s1', 'l2');
    expect(getState().selectedLineIds).toEqual(['l1', 'l2']);
    expect(getState().selection.lineId).toBe('l2');

    toggleLineSelection('s1', 'l3');
    expect(getState().selectedLineIds).toEqual(['l1', 'l2', 'l3']);

    // Shift-click removes l2 while keeping l1 and l3
    toggleLineSelection('s1', 'l2');
    expect(getState().selectedLineIds).toEqual(['l1', 'l3']);

    // Shift-click removes remaining items until empty (graceful clear)
    toggleLineSelection('s1', 'l3');
    expect(getState().selectedLineIds).toEqual(['l1']);
    expect(getState().selection.lineId).toBe('l1');

    toggleLineSelection('s1', 'l1');
    expect(getState().selectedLineIds).toEqual([]);
    expect(getState().selection.lineId).toBeUndefined();

    // setSelectedLines dedupes and filters invalid ids
    setSelectedLines('s1', ['l1', 'l3', 'l1', 'does-not-exist']);
    expect(getState().selectedLineIds).toEqual(['l1', 'l3']);

    // Clicking without Shift narrows to one bubble
    select({ beatId: 's1', conversationId: 'c1', lineId: 'l1' });
    expect(getState().selectedLineIds).toEqual(['l1']);

    // Switching beats resets selectedLineIds cleanly
    setSelectedLines('s1', ['l1', 'l2']);
    expect(getState().selectedLineIds).toEqual(['l1', 'l2']);
    select({ beatId: 'p1' });
    expect(getState().selectedLineIds).toEqual([]);
    expect(getState().selection.lineId).toBeUndefined();

    // Shift-clicking on a new beat starts fresh for that beat
    toggleLineSelection('p1', 'p_l1');
    expect(getState().selection.beatId).toBe('p1');
    expect(getState().selection.conversationId).toBe('c2');
    expect(getState().selectedLineIds).toEqual(['p_l1']);
  });

  it('commits a multi-bubble drag as a single undo step and restores multi-selection on undo/redo', () => {
    setSelectedLines('s1', ['l1', 'l2', 'l3']);
    const p0 = getState().project!;
    const starts = resolveSelectedBubbleStarts(p0, 's1', 'c1', '9x16', ['l1', 'l2', 'l3'], SAMPLE_BOXES);

    beginPointerGesture();
    update((d) => moveLines(d, 'c1', '9x16', computeGroupMoveUpdates(starts, 15, -10)), { key: 'pos:group:1' });
    update((d) => moveLines(d, 'c1', '9x16', computeGroupMoveUpdates(starts, 40, -25)), { key: 'pos:group:1' });
    endPointerGesture();

    expect(getState().past).toHaveLength(1);
    const linesAfter = getState().project!.conversations[0].lines;
    expect(linesAfter[0].positions?.['9x16']).toEqual({ x: 120, y: 215 });
    expect(linesAfter[1].positions?.['9x16']).toEqual({ x: 440, y: 475 });
    expect(linesAfter[2].positions?.['9x16']).toEqual({ x: 160, y: 695 });

    // One Cmd+Z undoes the entire group move and preserves the multi-selection
    undo();
    const linesUndone = getState().project!.conversations[0].lines;
    expect(linesUndone[0].positions?.['9x16']).toBeUndefined();
    expect(linesUndone[1].positions?.['9x16']).toEqual({ x: 400, y: 500 });
    expect(linesUndone[2].positions?.['9x16']).toBeUndefined();
    expect(getState().selectedLineIds).toEqual(['l1', 'l2', 'l3']);

    redo();
    const linesRedone = getState().project!.conversations[0].lines;
    expect(linesRedone[0].positions?.['9x16']).toEqual({ x: 120, y: 215 });
    expect(linesRedone[1].positions?.['9x16']).toEqual({ x: 440, y: 475 });
    expect(linesRedone[2].positions?.['9x16']).toEqual({ x: 160, y: 695 });
    expect(getState().selectedLineIds).toEqual(['l1', 'l2', 'l3']);
  });

  it('nudges all selected scene bubbles together in one undo step and ignores phone beats', () => {
    setSelectedLines('s1', ['l1', 'l2']);
    expect(canNudgeSelectedBubbles()).toBe(true);

    // 1px nudge + Shift 10px nudge coalesce for the same selection into one undo step
    expect(nudgeSelectedBubbles(1, 0)).toBe(true);
    expect(nudgeSelectedBubbles(10, -10)).toBe(true);

    expect(getState().past).toHaveLength(1);
    const lines = getState().project!.conversations[0].lines;
    expect(lines[0].positions?.['9x16']).toEqual({ x: 91, y: 230 });
    expect(lines[1].positions?.['9x16']).toEqual({ x: 411, y: 490 });
    // Unselected bubble l3 did not move
    expect(lines[2].positions).toBeUndefined();

    undo();
    expect(getState().project!.conversations[0].lines[0].positions?.['9x16']).toBeUndefined();
    expect(getState().project!.conversations[0].lines[1].positions?.['9x16']).toEqual({ x: 400, y: 500 });

    // Phone beats cannot bubble-nudge
    setSelectedLines('p1', ['p_l1', 'p_l2']);
    expect(canNudgeSelectedBubbles()).toBe(false);
    expect(nudgeSelectedBubbles(10, 0)).toBe(false);
  });
});
