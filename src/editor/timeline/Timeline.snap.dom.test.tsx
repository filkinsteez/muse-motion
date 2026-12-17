import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type Project } from '../../engine/schema';
import { getState, setState } from '../store';
import { Timeline } from './Timeline';

interface PointerInit {
  shiftKey?: boolean;
  altKey?: boolean;
}

function pointer(type: string, clientX: number, clientY: number, init: PointerInit = {}): Event {
  const options = {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    clientX,
    clientY,
    pointerId: 1,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
  };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== 1) Object.defineProperty(ev, 'pointerId', { value: 1 });
  return ev;
}

function phone(id: string, startFrame: number) {
  return {
    id,
    label: `Phone ${id.toUpperCase()}`,
    enabled: true,
    startFrame,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
    screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
    screenStartFrame: 24,
  };
}

/** One 312-frame end card on a 960px timeline → 3 px per frame (8px snap reach ≈ 2 frames); phones f40–f160, f60–f180, f80–f200. */
function makeProject(): Project {
  return parseProject({
    ...createEmptyProject('timeline-snap-test'),
    formats: ['16x9'],
    beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [phone('a', 40), phone('b', 60), phone('c', 80)],
  });
}

describe('Timeline Shift-snapping to in/out points', () => {
  let host: HTMLDivElement;
  let root: Root;
  let origResizeObserver: typeof globalThis.ResizeObserver;
  let origClientWidth: PropertyDescriptor | undefined;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    origResizeObserver = globalThis.ResizeObserver;
    origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 960 });
    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(private cb: ResizeObserverCallback) {}
      observe(target: Element) {
        this.cb([{ target, contentRect: { width: 960, height: 320 } as DOMRectReadOnly } as ResizeObserverEntry], this as unknown as ResizeObserver);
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
      frame: 0,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection: { beatId: 'end-card' },
      selectedLineIds: [],
      past: [],
      future: [],
      timelineZoom: 1,
    });
    act(() => {
      root.render(
        <TooltipProvider>
          <Timeline />
        </TooltipProvider>,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    globalThis.ResizeObserver = origResizeObserver;
    if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
    else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  });

  const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const overlay = (id: string) => getState().project!.deviceOverlays!.find((o) => o.id === id)!;
  const press = (testId: string, init: PointerInit = {}) => act(() => byTestId(testId)!.dispatchEvent(pointer('pointerdown', 500, 40, init)));
  const moveTo = (dx: number, init: PointerInit = {}) => act(() => window.dispatchEvent(pointer('pointermove', 500 + dx, 40, init)));
  const releaseAt = (dx: number) => act(() => window.dispatchEvent(pointer('pointerup', 500 + dx, 40)));
  const snapLine = () => byTestId('snap-line');

  it("Shift-dragging a clip's out edge snaps it to another clip's out point, then Shift-up moves on without a jump", () => {
    press('device-overlay-a-out');
    // no Shift: free trim to f170, nothing to show
    moveTo(30);
    expect(overlay('a').durationFrames).toBe(130);
    expect(snapLine()).toBeNull();

    // Shift held: f179 is within 8px of B's out point at f180, so A's end lands exactly there
    moveTo(57, { shiftKey: true });
    expect(overlay('a').startFrame + overlay('a').durationFrames).toBe(180);
    expect(snapLine()?.getAttribute('data-frame')).toBe('180');
    expect(byTestId('snap-target')?.getAttribute('data-item')).toBe('clip:b');

    // Shift released at the same spot: the edge stays on f180 and the snap line goes away
    moveTo(57);
    expect(overlay('a').startFrame + overlay('a').durationFrames).toBe(180);
    expect(snapLine()).toBeNull();
    // ...and keeps following the pointer from there
    moveTo(66);
    expect(overlay('a').startFrame + overlay('a').durationFrames).toBe(183);

    releaseAt(66);
    expect(snapLine()).toBeNull();
    expect(getState().past).toHaveLength(1);
  });

  it('Shift-click still toggles a clip; Shift-dragging a selected clip moves the group and snaps instead', () => {
    press('device-overlay-c', { shiftKey: true });
    releaseAt(0);
    press('device-overlay-a', { shiftKey: true });
    releaseAt(0);
    expect(getState().selection).toEqual({ deviceOverlayId: 'a', deviceOverlayIds: ['c', 'a'] });

    // A (f40) and C (f80) move together; A's start lands 1 frame shy of B's start (f60) and snaps onto it
    press('device-overlay-c', { shiftKey: true });
    moveTo(30, { shiftKey: true });
    moveTo(57, { shiftKey: true });
    expect(snapLine()?.getAttribute('data-frame')).toBe('60');
    releaseAt(57);
    expect(['a', 'b', 'c'].map((id) => overlay(id).startFrame)).toEqual([60, 60, 100]);
    expect(getState().selection.deviceOverlayIds).toEqual(['c', 'a']);
  });

  it('a pill edge snaps too, but never to its own clip-mates being dragged', () => {
    // A's In pill ends at f64; pulled to f61 it snaps onto B's start at f60
    press('entrance-a-out');
    moveTo(-10, { shiftKey: true });
    expect(overlay('a').entrance.durationFrames).toBe(20);
    expect(byTestId('snap-target')?.getAttribute('data-item')).toBe('clip:b');
    releaseAt(-10);
    expect(snapLine()).toBeNull();
  });

  it('⌥⇧-dragging an edge retimes the group so the dragged edge lands on the playhead', () => {
    act(() => setState({ frame: 104, selection: { deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] } }));
    press('device-overlay-c-out', { altKey: true });
    moveTo(-285, { altKey: true, shiftKey: true });
    expect(byTestId('retime-readout')?.textContent).toBe('40%');
    expect(byTestId('snap-target')?.getAttribute('data-item')).toBe('playhead');
    expect(overlay('c').startFrame + overlay('c').durationFrames).toBe(104);
    releaseAt(-285);
  });
});
