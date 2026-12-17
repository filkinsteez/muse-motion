import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type Project } from '../../engine/schema';
import { select, undo } from '../actions';
import { installShortcuts } from '../shortcuts';
import { getState, setState } from '../store';
import { Timeline } from './Timeline';

function pointer(type: string, clientX: number, init: { shiftKey?: boolean } = {}): Event {
  const options = {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    clientX,
    clientY: 0,
    pointerId: 1,
    shiftKey: init.shiftKey ?? false,
  };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== 1) Object.defineProperty(ev, 'pointerId', { value: 1 });
  return ev;
}

function phone(id: string, startFrame: number, finish: string) {
  return {
    id,
    label: `Phone ${id.toUpperCase()}`,
    enabled: true,
    startFrame,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
    screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
    screenStartFrame: 24,
  };
}

/** One 312-frame end card on a 960px timeline → 3 px per frame; three overlapping end-card phones. */
function makeProject(): Project {
  return parseProject({
    ...createEmptyProject('timeline-multi-phone-test'),
    formats: ['16x9'],
    beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [phone('a', 40, 'cobalt'), phone('b', 60, 'terracotta'), phone('c', 80, 'cobalt')],
  });
}

describe('Timeline phone multi-select: shift-click, group drag, group delete / duplicate', () => {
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

  const clip = (id: string) => {
    const node = host.querySelector<HTMLElement>(`[data-testid="device-overlay-${id}"]`);
    if (!node) throw new Error(`missing clip ${id}`);
    return node;
  };
  const isSelected = (id: string) => clip(id).hasAttribute('data-selected');
  const click = (id: string, init: { shiftKey?: boolean } = {}) =>
    act(() => {
      clip(id).dispatchEvent(pointer('pointerdown', 200, init));
      window.dispatchEvent(pointer('pointerup', 200, init));
    });
  const drag = (id: string, dx: number) =>
    act(() => {
      clip(id).dispatchEvent(pointer('pointerdown', 200));
      window.dispatchEvent(pointer('pointermove', 200 + dx / 2));
      window.dispatchEvent(pointer('pointermove', 200 + dx));
      window.dispatchEvent(pointer('pointerup', 200 + dx));
    });
  const starts = () => getState().project!.deviceOverlays!.map((o) => o.startFrame);
  const scroller = () => host.querySelector<HTMLElement>('[data-testid="timeline"] [tabindex="0"]')!;
  const key = (init: KeyboardEventInit) => act(() => scroller().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));

  it('plain click selects one phone; shift-click adds and removes; every selected clip shows selected', () => {
    click('a');
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });

    click('b', { shiftKey: true });
    click('c', { shiftKey: true });
    expect(getState().selection).toEqual({ deviceOverlayId: 'c', deviceOverlayIds: ['a', 'b', 'c'] });
    expect(['a', 'b', 'c'].map(isSelected)).toEqual([true, true, true]);

    click('b', { shiftKey: true });
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'c']);
    expect(['a', 'b', 'c'].map(isSelected)).toEqual([true, false, true]);

    // a click without dragging on a group member selects just that phone
    click('c');
    expect(getState().selection).toEqual({ deviceOverlayId: 'c' });
    expect(['a', 'b', 'c'].map(isSelected)).toEqual([false, false, true]);
  });

  it('dragging any selected clip moves all of them together, clamped at frame 0, one undo step per drag', () => {
    act(() => select({ deviceOverlayId: 'c', deviceOverlayIds: ['a', 'b', 'c'] }));

    drag('b', 30);
    expect(starts()).toEqual([50, 70, 90]);
    expect(getState().past).toHaveLength(1);
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'b', 'c']);

    drag('c', -600);
    expect(starts()).toEqual([0, 20, 40]);
    expect(getState().past).toHaveLength(2);

    act(() => undo());
    expect(starts()).toEqual([50, 70, 90]);
    act(() => undo());
    expect(starts()).toEqual([40, 60, 80]);
  });

  it('dragging an unselected clip still moves only that clip and selects it', () => {
    act(() => select({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b'] }));
    drag('c', 30);
    expect(starts()).toEqual([40, 60, 90]);
    expect(getState().selection).toEqual({ deviceOverlayId: 'c' });
  });

  it('Delete removes every selected phone and ⌘D duplicates them, each as one undo step', () => {
    act(() => select({ deviceOverlayId: 'c', deviceOverlayIds: ['a', 'c'] }));
    key({ key: 'Delete' });
    expect(getState().project!.deviceOverlays!.map((o) => o.id)).toEqual(['b']);
    expect(getState().past).toHaveLength(1);
    act(() => undo());
    expect(getState().project!.deviceOverlays!.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'c']);

    key({ key: 'd', metaKey: true });
    const labels = getState().project!.deviceOverlays!.map((o) => o.label);
    expect(labels).toEqual(['Phone A', 'Phone A copy', 'Phone B', 'Phone C', 'Phone C copy']);
    expect(getState().selection.deviceOverlayIds).toHaveLength(2);
    expect(host.querySelectorAll('[data-testid^="device-overlay-"][data-selected]')).toHaveLength(2);
    expect(getState().past).toHaveLength(1);
    act(() => undo());
    expect(getState().project!.deviceOverlays!).toHaveLength(3);
  });

  it('clicking empty timeline space or pressing Esc drops the group back to the primary phone', () => {
    act(() => select({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b', 'c'] }));
    const content = scroller().firstElementChild as HTMLElement;
    act(() => {
      content.dispatchEvent(pointer('pointerdown', 900));
    });
    expect(getState().selection).toEqual({ deviceOverlayId: 'b' });

    const uninstall = installShortcuts();
    try {
      act(() => select({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b'] }));
      act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      expect(getState().selection).toEqual({ deviceOverlayId: 'b' });
      expect(['a', 'b', 'c'].map(isSelected)).toEqual([false, true, false]);
    } finally {
      uninstall();
    }
  });
});
