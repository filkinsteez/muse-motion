import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type DeviceOverlay, type Project } from '../../engine/schema';
import { clearDeviceOverlayGroup, sanitizeSelection, select, selectedDeviceOverlayIds, toggleDeviceOverlaySelection, undo } from '../actions';
import { getState, setState } from '../store';
import {
  clampGroupShift,
  deleteDeviceOverlaysByIds,
  duplicateDeviceOverlaysByIds,
  editDeviceOverlays,
  groupPreviewFrame,
  overlaysByIds,
  shiftDeviceOverlays,
} from './deviceOverlayGroupOps';

function phone(id: string, startFrame: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    label: id.toUpperCase(),
    enabled: true,
    startFrame,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
    screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
    screenStartFrame: 24,
    ...extra,
  };
}

function makeProject(): Project {
  return parseProject({
    ...createEmptyProject('device-overlay-group-test'),
    formats: ['16x9'],
    beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [
      phone('a', 40, { pairId: 'pair-1' }),
      phone('b', 60, { pairId: 'pair-1', device: { kind: 'webgl3d', finish: 'terracotta' } }),
      phone('c', 80),
    ],
  });
}

const overlay = (id: string): DeviceOverlay => getState().project!.deviceOverlays!.find((o) => o.id === id)!;
const starts = () => getState().project!.deviceOverlays!.map((o) => [o.id, o.startFrame]);

beforeEach(() => {
  const project = makeProject();
  setState({
    project,
    projectKey: project.id,
    frame: 0,
    playing: false,
    format: '16x9',
    locale: project.defaultLocale,
    selection: { beatId: 'end-card' },
    selectedLineIds: [],
    past: [],
    future: [],
  });
});

describe('phone multi-selection in the editor store', () => {
  it('shift-toggles phones in and out, keeping the clicked phone as primary', () => {
    select({ deviceOverlayId: 'a' });
    expect(getState().selection.deviceOverlayIds).toBeUndefined();

    toggleDeviceOverlaySelection('b');
    expect(getState().selection).toMatchObject({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b'] });
    expect(getState().selection.beatId).toBeUndefined();

    toggleDeviceOverlaySelection('c');
    expect(selectedDeviceOverlayIds(getState().selection)).toEqual(['a', 'b', 'c']);

    toggleDeviceOverlaySelection('c');
    expect(getState().selection).toMatchObject({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b'] });

    // dropping to one phone leaves a plain single selection
    toggleDeviceOverlaySelection('a');
    expect(getState().selection).toEqual({ deviceOverlayId: 'b' });

    // shift-clicking the only selected phone deselects it
    toggleDeviceOverlaySelection('b');
    expect(getState().selection).toEqual({});
  });

  it('starts a fresh group from a selected beat, and from a pose / In pill of a phone', () => {
    toggleDeviceOverlaySelection('a');
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });

    select({ deviceOverlayId: 'c', entrance: true });
    toggleDeviceOverlaySelection('b');
    expect(getState().selection).toEqual({ deviceOverlayId: 'b', deviceOverlayIds: ['c', 'b'] });
  });

  it('a plain select, a beat, Esc / empty space, or a sub-pill drops the group', () => {
    select({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] });
    select({ deviceOverlayId: 'c' });
    expect(getState().selection).toEqual({ deviceOverlayId: 'c' });

    select({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b'] });
    expect(clearDeviceOverlayGroup()).toBe(true);
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });
    expect(clearDeviceOverlayGroup()).toBe(false);

    select({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b'] });
    select({ lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });

    select({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b'] });
    select({ beatId: 'end-card' });
    expect(getState().selection).toEqual({ beatId: 'end-card' });
  });

  it('sanitizes the group against the project: drops missing ids, sub-selections, and groups of one', () => {
    const project = getState().project!;
    expect(sanitizeSelection({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'gone', 'b', 'a'], entrance: true, poseId: 'x' }, project)).toEqual({
      deviceOverlayId: 'b',
      deviceOverlayIds: ['a', 'b'],
    });
    expect(sanitizeSelection({ deviceOverlayId: 'gone', deviceOverlayIds: ['a', 'c'] }, project)).toEqual({
      deviceOverlayId: 'c',
      deviceOverlayIds: ['a', 'c'],
    });
    expect(sanitizeSelection({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'gone'] }, project)).toEqual({ deviceOverlayId: 'a' });
  });
});

describe('phone group operations', () => {
  it('clamps a group shift so the earliest clip stops at frame 0', () => {
    expect(clampGroupShift([40, 60, 80], 10)).toBe(10);
    expect(clampGroupShift([40, 60, 80], -100)).toBe(-40);
    expect(clampGroupShift([], -5)).toBe(0);
  });

  it('shifts clips together keeping offsets, merging a keyed scrub into one undo step', () => {
    const from = overlaysByIds(getState().project!, ['c', 'a']).map((o) => ({ id: o.id, startFrame: o.startFrame }));
    expect(from.map((s) => s.id)).toEqual(['a', 'c']);
    shiftDeviceOverlays(from, 5, 'scrub');
    shiftDeviceOverlays(from, -70, 'scrub');
    expect(starts()).toEqual([
      ['a', 0],
      ['b', 60],
      ['c', 40],
    ]);
    expect(getState().past).toHaveLength(1);
    undo();
    expect(starts()).toEqual([
      ['a', 40],
      ['b', 60],
      ['c', 80],
    ]);
  });

  it('edits every selected phone in one undo step', () => {
    editDeviceOverlays(['a', 'b', 'c'], (o) => {
      o.entrance = { ...o.entrance, direction: 'left', durationFrames: 30 };
    });
    expect(getState().project!.deviceOverlays!.map((o) => [o.entrance.direction, o.entrance.durationFrames])).toEqual([
      ['left', 30],
      ['left', 30],
      ['left', 30],
    ]);
    expect(getState().past).toHaveLength(1);
    undo();
    expect(overlay('a').entrance.direction).toBe('bottom');
    expect(overlay('c').entrance.durationFrames).toBe(24);
  });

  it('deletes all selected phones as one undo step and restores the group on undo', () => {
    select({ deviceOverlayId: 'c', deviceOverlayIds: ['a', 'c'] });
    deleteDeviceOverlaysByIds(['a', 'c']);
    expect(getState().project!.deviceOverlays!.map((o) => o.id)).toEqual(['b']);
    expect(getState().selection).toEqual({ deviceOverlayId: 'b' });
    expect(getState().past).toHaveLength(1);

    undo();
    expect(getState().project!.deviceOverlays!.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(getState().selection).toEqual({ deviceOverlayId: 'c', deviceOverlayIds: ['a', 'c'] });
  });

  it('duplicates all selected phones with one shared offset, re-paired copies, and the copies selected', () => {
    select({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b'] });
    duplicateDeviceOverlaysByIds(['a', 'b']);
    const list = getState().project!.deviceOverlays!;
    expect(list.map((o) => o.label)).toEqual(['A', 'A copy', 'B', 'B copy', 'C']);
    const [a, aCopy, b, bCopy] = list;
    expect(aCopy!.startFrame - a!.startFrame).toBe(24);
    expect(bCopy!.startFrame - b!.startFrame).toBe(24);
    expect(aCopy!.pairId).toBe(bCopy!.pairId);
    expect(aCopy!.pairId).not.toBe('pair-1');
    expect(getState().selection).toEqual({ deviceOverlayId: bCopy!.id, deviceOverlayIds: [aCopy!.id, bCopy!.id] });
    expect(getState().past).toHaveLength(1);

    undo();
    expect(getState().project!.deviceOverlays!.map((o) => o.id)).toEqual(['a', 'b', 'c']);
  });

  it('previews the first frame where every selected phone has landed, else the primary phone', () => {
    const overlays = getState().project!.deviceOverlays!;
    // a lands at 64, b at 84, c at 104; all three end at 159 or later
    expect(groupPreviewFrame(overlays, 'a', 0)).toBe(104);
    expect(groupPreviewFrame(overlays, 'a', 120)).toBeNull();
    const apart = [
      { ...overlays[0]!, startFrame: 0, durationFrames: 40 },
      { ...overlays[1]!, startFrame: 100, durationFrames: 40 },
    ];
    expect(groupPreviewFrame(apart, overlays[1]!.id, 10)).toBe(124);
    expect(groupPreviewFrame(apart, overlays[1]!.id, 110)).toBeNull();
  });
});
