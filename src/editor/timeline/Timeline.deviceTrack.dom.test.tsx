import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject } from '../../engine/schema';
import { select } from '../actions';
import { getState, setState } from '../store';
import {
  addDeviceOverlayAtPlayhead,
  addFocusSwapPairAtPlayhead,
  addSideBySidePairAtPlayhead,
  deleteDeviceOverlayById,
  packDeviceOverlayLanes,
  pickContrastingFinish,
  swapFocusAtPlayhead,
} from './deviceOverlayOps';
import { Timeline } from './Timeline';

function makeProject() {
  const base = createEmptyProject('device-track-test');
  return parseProject({
    ...base,
    formats: ['16x9'],
    participants: [
      {
        id: 'sara',
        kind: 'user',
        displayName: 'Sara',
        ownerLabel: 'You',
        color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' },
        sceneAnchors: {},
      },
      {
        id: 'ed',
        kind: 'user',
        displayName: 'Ed',
        ownerLabel: 'Ed',
        color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' },
        sceneAnchors: {},
      },
    ],
    beats: [
      {
        id: 'end-card',
        label: 'End card',
        type: 'card',
        durationFrames: 144,
        text: 'Bring your people and plans together, with Muse Network.',
        background: '#FFFFFF',
        color: '#111112',
      },
    ],
    deviceOverlays: [
      {
        id: 'muse-network-phone',
        label: 'Muse Network UI (phone)',
        enabled: true,
        startFrame: 44,
        durationFrames: 100,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 24,
      },
    ],
  });
}

describe('Timeline multi-lane Device overlay track & dual-phone presets', () => {
  let host: HTMLDivElement;
  let root: Root;
  let origResizeObserver: typeof globalThis.ResizeObserver;
  let origClientWidth: PropertyDescriptor | undefined;
  let origClientHeight: PropertyDescriptor | undefined;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    origResizeObserver = globalThis.ResizeObserver;
    origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    origClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 960 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 220 });
    globalThis.ResizeObserver = class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [{ target, contentRect: { width: 960, height: 220 } as DOMRectReadOnly } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    const project = makeProject();
    setState({
      project,
      projectKey: project.id,
      frame: 60,
      playing: false,
      format: '16x9',
      locale: 'en-US',
      selection: { beatId: 'end-card' },
      selectedLineIds: [],
      past: [],
      future: [],
      timelineZoom: 1,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    globalThis.ResizeObserver = origResizeObserver;
    if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
    else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    if (origClientHeight) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClientHeight);
    else delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  });

  const renderTimeline = () => {
    act(() => {
      root.render(
        <TooltipProvider>
          <Timeline />
        </TooltipProvider>,
      );
    });
  };

  it('renders a single Device lane with swatch dot, + Device trigger, clip block, and In pill when no overlays overlap', () => {
    renderTimeline();

    const header = host.querySelector('[data-testid="device-track-header"]');
    expect(header).not.toBeNull();
    expect(header?.textContent).toContain('Device');
    expect(header?.textContent).not.toContain('Device 1');
    expect(host.querySelector('[data-testid="device-track-header-1"]')).toBeNull();
    expect(host.querySelector('[data-testid="add-device-overlay"]')).not.toBeNull();
    const clip = host.querySelector('[data-testid="device-overlay-muse-network-phone"]');
    expect(clip).not.toBeNull();
    expect(clip?.textContent).toContain('Muse Network UI (phone)');
    expect(host.querySelector('[data-testid="device-swatch-muse-network-phone"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="device-overlay-muse-network-phone-in"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="device-overlay-muse-network-phone-out"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="entrance-muse-network-phone"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="beat-end-card"]')).not.toBeNull();
  });

  it('packs non-overlapping overlays into 1 lane and auto-expands overlapping overlays into Device 1 / Device 2 lanes', () => {
    const base = makeProject().deviceOverlays![0]!;
    // Non-overlapping stays 1 lane
    const nonOverlap = packDeviceOverlayLanes([
      { ...base, id: 'a', startFrame: 0, durationFrames: 40, lane: 0 },
      { ...base, id: 'b', startFrame: 50, durationFrames: 40, lane: 1 },
    ]);
    expect(nonOverlap.laneCount).toBe(1);
    expect(nonOverlap.items.map((x) => x.lane)).toEqual([0, 0]);

    // Overlapping expands cleanly to 2 lanes
    const overlap = packDeviceOverlayLanes([
      { ...base, id: 'a', startFrame: 0, durationFrames: 60, lane: 0 },
      { ...base, id: 'b', startFrame: 20, durationFrames: 60, lane: 1 },
    ]);
    expect(overlap.laneCount).toBe(2);
    expect(overlap.items.map((x) => x.lane)).toEqual([0, 1]);
  });

  it('adds Side-by-Side pair preset with contrasting finishes, opposing +-10 deg yaw, and 2 packed Device lanes', () => {
    renderTimeline();

    act(() => {
      addSideBySidePairAtPlayhead();
    });

    const overlays = getState().project?.deviceOverlays ?? [];
    expect(overlays).toHaveLength(2);
    const [phoneA, phoneB] = overlays;
    expect(phoneA?.lane).toBe(0);
    expect(phoneB?.lane).toBe(1);
    expect(phoneA?.pairId).toBeTruthy();
    expect(phoneB?.pairId).toBe(phoneA?.pairId);
    expect(phoneA?.device.kind === 'webgl3d' && phoneB?.device.kind === 'webgl3d').toBe(true);
    if (phoneA?.device.kind === 'webgl3d' && phoneB?.device.kind === 'webgl3d') {
      expect(phoneB.device.finish).toBe(pickContrastingFinish(phoneA.device.finish));
      expect(phoneA.device.turn?.yawEndDeg).toBe(-10);
      expect(phoneB.device.turn?.yawEndDeg).toBe(10);
    }
    expect(phoneA?.layout['16x9']?.cx).toBeLessThan(phoneB!.layout['16x9']!.cx);

    // Timeline immediately shows Device 1 and Device 2 headers + swatch dots
    expect(host.querySelector('[data-testid="device-track-header"]')?.textContent).toContain('Device 1');
    expect(host.querySelector('[data-testid="device-track-header-1"]')?.textContent).toContain('Device 2');
    expect(host.querySelector(`[data-testid="device-swatch-${phoneB!.id}"]`)).not.toBeNull();

    // Deleting Phone B collapses timeline cleanly back to a single Device lane
    act(() => {
      deleteDeviceOverlayById(phoneB!.id);
    });
    expect(getState().project?.deviceOverlays).toHaveLength(1);
    expect(host.querySelector('[data-testid="device-track-header-1"]')).toBeNull();
    expect(host.querySelector('[data-testid="device-track-header"]')?.textContent).not.toContain('Device 1');
  });

  it('adds Focus Swap (A -> B) preset with recessed back phone, Swap pills, pose selection, and contextual swapFocusAtPlayhead', () => {
    // Start fresh with zero overlays so Focus Swap creates both Phone A (cobalt) and Phone B (terracotta)
    const emptyProj = makeProject();
    emptyProj.deviceOverlays = [];
    setState({ project: emptyProj, frame: 10, selection: { beatId: 'end-card' } });
    renderTimeline();

    act(() => {
      addFocusSwapPairAtPlayhead();
    });

    const overlays = getState().project?.deviceOverlays ?? [];
    expect(overlays).toHaveLength(2);
    const [phoneA, phoneB] = overlays;
    expect(phoneA?.device.kind === 'webgl3d' ? phoneA.device.finish : null).toBe('cobalt');
    expect(phoneB?.device.kind === 'webgl3d' ? phoneB.device.finish : null).toBe('terracotta');
    expect(phoneA?.poses).toHaveLength(1);
    expect(phoneA?.poses?.[0]).toMatchObject({ depth: -1, opacity: 0.55, arcX: -0.55 });
    expect(phoneB?.poses).toHaveLength(2);
    expect(phoneB?.poses?.[0]).toMatchObject({ startFrame: 0, durationFrames: 0, depth: -1, opacity: 0.55 });
    expect(phoneB?.poses?.[1]).toMatchObject({ depth: 0, opacity: 1, arcX: 0.55 });

    // Swap sub-pill renders for Phone A and Phone B and selects poseId cleanly
    const swapPillA = host.querySelector(`[data-testid="pose-${phoneA!.id}-${phoneA!.poses![0]!.id}"]`);
    const swapPillB = host.querySelector(`[data-testid="pose-${phoneB!.id}-${phoneB!.poses![1]!.id}"]`);
    expect(swapPillA?.textContent).toContain('Swap');
    expect(swapPillB?.textContent).toContain('Swap');

    act(() => {
      select({ deviceOverlayId: phoneB!.id, poseId: phoneB!.poses![1]!.id });
    });
    expect(getState().selection).toMatchObject({
      deviceOverlayId: phoneB!.id,
      poseId: phoneB!.poses![1]!.id,
    });
    expect(getState().selection.beatId).toBeUndefined();
    expect(getState().selection.entrance).toBeUndefined();
    expect(getState().selection.punchIn).toBeUndefined();

    // Selecting a beat clears deviceOverlayId & poseId
    act(() => {
      select({ beatId: 'end-card' });
    });
    expect(getState().selection.beatId).toBe('end-card');
    expect(getState().selection.deviceOverlayId).toBeUndefined();
    expect(getState().selection.poseId).toBeUndefined();

    // Contextual swapFocusAtPlayhead appends synchronized cross-arc poses at current playhead
    act(() => {
      setState({ frame: 90 });
      swapFocusAtPlayhead(phoneA!.id);
    });
    const updatedA = getState().project!.deviceOverlays!.find((o) => o.id === phoneA!.id)!;
    const updatedB = getState().project!.deviceOverlays!.find((o) => o.id === phoneB!.id)!;
    expect(updatedA.poses!.length).toBe(2);
    expect(updatedB.poses!.length).toBe(3);
    expect(getState().selection.poseId).toBeTruthy();

    // Direct single overlay helper still works cleanly at frame 0
    act(() => {
      setState({ frame: 0 });
      addDeviceOverlayAtPlayhead();
    });
    expect(getState().project?.deviceOverlays).toHaveLength(3);
    expect(getState().project?.deviceOverlays?.[2]?.startFrame).toBe(0);
  });
});
