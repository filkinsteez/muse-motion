import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject } from '../../engine/schema';
import { getState, setState } from '../store';
import { Timeline } from './Timeline';
import { zoomTimeline } from './zoom';

const card = (id: string, durationFrames: number) => ({ id, type: 'card', durationFrames, text: id, background: '#FFFFFF', color: '#111112' });

describe('Timeline zoom: ⌥/⌘-scroll and ⌘+ / ⌘− / ⌘0', () => {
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
    const project = parseProject({ ...createEmptyProject('timeline-zoom-test'), formats: ['16x9'], beats: [card('a', 120), card('b', 120)] });
    setState({
      project,
      projectKey: project.id,
      frame: 0,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection: {},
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

  const scroller = () => {
    const tracks = host.querySelector<HTMLDivElement>('[data-testid="timeline"] [tabindex="0"]');
    expect(tracks).not.toBeNull();
    return tracks!;
  };
  const wheel = (init: WheelEventInit) => {
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 200, ...init });
    act(() => {
      scroller().dispatchEvent(ev);
    });
    return ev;
  };

  it('zooms in on ⌥-scroll up and blocks the browser scroll', () => {
    const ev = wheel({ altKey: true, deltaY: -100 });
    expect(ev.defaultPrevented).toBe(true);
    expect(getState().timelineZoom).toBeGreaterThan(1);
  });

  it('still zooms on ⌘-scroll, and leaves a plain scroll alone', () => {
    const plain = wheel({ deltaY: -100 });
    expect(plain.defaultPrevented).toBe(false);
    expect(getState().timelineZoom).toBe(1);
    wheel({ metaKey: true, deltaY: -100 });
    expect(getState().timelineZoom).toBeGreaterThan(1);
  });

  it('steps with ⌘+ / ⌘−, fits with ⌘0, and clamps to the fitted width', () => {
    act(() => void zoomTimeline('in'));
    expect(getState().timelineZoom).toBeCloseTo(1.5);
    act(() => void zoomTimeline('in'));
    expect(getState().timelineZoom).toBeCloseTo(2.25);
    act(() => void zoomTimeline('out'));
    expect(getState().timelineZoom).toBeCloseTo(1.5);
    act(() => void zoomTimeline('fit'));
    expect(getState().timelineZoom).toBe(1);
    act(() => void zoomTimeline('out'));
    expect(getState().timelineZoom).toBe(1);
  });

  it('reports no timeline once it unmounts', () => {
    act(() => root.unmount());
    expect(zoomTimeline('in')).toBe(false);
    root = createRoot(host);
  });
});
