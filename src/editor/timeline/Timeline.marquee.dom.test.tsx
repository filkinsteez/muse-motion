import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type Project } from '../../engine/schema';
import { select, undo } from '../actions';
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

/** One 312-frame end card on a 960px timeline → 3 px per frame; three staggered end-card phones on three lanes. */
function makeProject(): Project {
  return parseProject({
    ...createEmptyProject('timeline-marquee-test'),
    formats: ['16x9'],
    beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [phone('a', 40), phone('b', 60), phone('c', 80)],
  });
}

describe('Timeline marquee: drag-select phones, then move / trim / ⌥-retime them together', () => {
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
  const clip = (id: string) => {
    const node = byTestId(`device-overlay-${id}`);
    if (!node) throw new Error(`missing clip ${id}`);
    return node;
  };
  /** A clip's box in timeline-content pixels (jsdom has no layout, so read the inline style the timeline set). */
  const clipBox = (id: string) => {
    const { left, top, width, height } = clip(id).style;
    return { left: parseFloat(left), top: parseFloat(top), right: parseFloat(left) + parseFloat(width), bottom: parseFloat(top) + parseFloat(height) };
  };
  const isSelected = (id: string) => clip(id).hasAttribute('data-selected');
  const scroller = () => host.querySelector<HTMLElement>('[data-testid="timeline"] [tabindex="0"]')!;
  const content = () => scroller().firstElementChild as HTMLElement;
  const overlays = () => getState().project!.deviceOverlays!;
  const spans = () => overlays().map((o) => [o.startFrame, o.durationFrames]);

  /** Presses on empty timeline space at `from`, moves through `to` steps, and (unless `hold`) releases there. */
  const sweep = (from: [number, number], to: [number, number], init: PointerInit = {}, hold = false) =>
    act(() => {
      content().dispatchEvent(pointer('pointerdown', from[0], from[1], init));
      window.dispatchEvent(pointer('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, init));
      window.dispatchEvent(pointer('pointermove', to[0], to[1], init));
      if (!hold) window.dispatchEvent(pointer('pointerup', to[0], to[1], init));
    });
  const release = () => act(() => window.dispatchEvent(pointer('pointerup', 0, 0)));
  const dragHandle = (testId: string, dx: number, init: PointerInit = {}, hold = false) =>
    act(() => {
      byTestId(testId)!.dispatchEvent(pointer('pointerdown', 500, 40, init));
      window.dispatchEvent(pointer('pointermove', 500 + dx / 2, 40, init));
      window.dispatchEvent(pointer('pointermove', 500 + dx, 40, init));
      if (!hold) window.dispatchEvent(pointer('pointerup', 500 + dx, 40, init));
    });
  const selectAllByMarquee = () => {
    const a = clipBox('a');
    const c = clipBox('c');
    sweep([a.left - 60, a.top + 2], [c.left + 30, c.top + 10]);
  };

  it('a drag on empty space draws a live box and selects every phone it touches; the canvas seeks to show them', () => {
    const a = clipBox('a');
    const c = clipBox('c');
    sweep([a.left - 60, a.top + 2], [c.left + 30, c.top + 10], {}, true);

    const box = byTestId('timeline-marquee');
    expect(box).not.toBeNull();
    expect(parseFloat(box!.style.width)).toBeGreaterThan(0);
    // selection follows the box while dragging
    expect(getState().selection).toEqual({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] });
    expect(['a', 'b', 'c'].map(isSelected)).toEqual([true, true, true]);

    release();
    expect(byTestId('timeline-marquee')).toBeNull();
    expect(getState().selection).toEqual({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] });
    // first frame where all three phones have landed
    expect(getState().frame).toBe(104);
    expect(getState().past).toHaveLength(0);
  });

  it('shrinking the box back off the phones restores the selection it started from', () => {
    const a = clipBox('a');
    act(() => {
      content().dispatchEvent(pointer('pointerdown', a.left - 60, a.top + 2));
      window.dispatchEvent(pointer('pointermove', a.left + 20, a.top + 10));
    });
    expect(getState().selection.deviceOverlayId).toBe('a');
    act(() => {
      window.dispatchEvent(pointer('pointermove', a.left - 40, a.top + 10));
      window.dispatchEvent(pointer('pointerup', a.left - 40, a.top + 10));
    });
    expect(getState().selection).toEqual({ beatId: 'end-card' });
  });

  it('shift-drag adds the phones it touches to the current selection', () => {
    act(() => select({ deviceOverlayId: 'a', lineId: undefined }));
    const c = clipBox('c');
    sweep([c.left + 20, c.top + 5], [c.left + 60, c.top + 25], { shiftKey: true });
    expect(getState().selection).toEqual({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'c'] });
    expect(['a', 'b', 'c'].map(isSelected)).toEqual([true, false, true]);
  });

  it('a click on empty space still narrows the group to its primary phone; small jitter never starts a box', () => {
    act(() => select({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b', 'c'] }));
    sweep([900, 250], [902, 251]);
    expect(byTestId('timeline-marquee')).toBeNull();
    expect(getState().selection).toEqual({ deviceOverlayId: 'b' });
    expect(getState().frame).toBe(0);

    // shift-click on empty space (no drag) behaves the same once released
    act(() => select({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b', 'c'] }));
    sweep([900, 250], [900, 250], { shiftKey: true });
    expect(getState().selection).toEqual({ deviceOverlayId: 'b' });
  });

  it('after a marquee, dragging any selected clip moves them all and Delete removes them all', () => {
    selectAllByMarquee();
    act(() => {
      clip('b').dispatchEvent(pointer('pointerdown', 200, 0));
      window.dispatchEvent(pointer('pointermove', 215, 0));
      window.dispatchEvent(pointer('pointermove', 230, 0));
      window.dispatchEvent(pointer('pointerup', 230, 0));
    });
    expect(overlays().map((o) => o.startFrame)).toEqual([50, 70, 90]);
    expect(getState().past).toHaveLength(1);

    act(() => scroller().dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })));
    expect(overlays()).toHaveLength(0);
    act(() => undo());
    expect(overlays()).toHaveLength(3);
  });

  it('dragging a selected clip edge trims every selected phone by the same amount, one undo step each', () => {
    selectAllByMarquee();
    dragHandle('device-overlay-b-out', -30);
    expect(spans()).toEqual([
      [40, 110],
      [60, 110],
      [80, 110],
    ]);
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'b', 'c']);

    dragHandle('device-overlay-a-in', 15);
    expect(spans()).toEqual([
      [45, 105],
      [65, 105],
      [85, 105],
    ]);
    expect(getState().past).toHaveLength(2);
    act(() => undo());
    act(() => undo());
    expect(spans()).toEqual([
      [40, 120],
      [60, 120],
      [80, 120],
    ]);
  });

  it('⌥-dragging a selected clip edge retimes all phones proportionally with a live % readout, as one undo step', () => {
    selectAllByMarquee();
    // pull phone C's end in by 20 frames: the group (f40–f200) scales to 87.5% around its start
    dragHandle('device-overlay-c-out', -60, { altKey: true }, true);
    expect(byTestId('retime-readout')?.textContent).toBe('88%');
    expect(spans()).toEqual([
      [40, 105],
      [58, 105],
      [75, 105],
    ]);
    expect(overlays().map((o) => o.entrance.durationFrames)).toEqual([21, 21, 21]);
    expect(overlays().map((o) => o.screenStartFrame)).toEqual([21, 21, 21]);

    release();
    expect(byTestId('retime-readout')).toBeNull();
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'b', 'c']);
    expect(getState().past).toHaveLength(1);
    act(() => undo());
    expect(spans()).toEqual([
      [40, 120],
      [60, 120],
      [80, 120],
    ]);
  });
});
