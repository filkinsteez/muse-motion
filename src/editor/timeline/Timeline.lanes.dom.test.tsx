import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat, type Project } from '../../engine/schema';
import { getState, setState } from '../store';
import { Timeline } from './Timeline';

function pointer(type: string, clientX: number): Event {
  const options = { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX, clientY: 0, pointerId: 1 };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== 1) Object.defineProperty(ev, 'pointerId', { value: 1 });
  return ev;
}

const card = (id: string, durationFrames: number) => ({ id, type: 'card', durationFrames, text: id, background: '#FFFFFF', color: '#111112' });
const pose = (id: string, startFrame: number, durationFrames: number) => ({
  id,
  startFrame,
  durationFrames,
  easing: 'easeInOutCubic',
  layout: { '16x9': { cx: 960, cy: 600, height: 1800 } },
});

function phoneBeat(poses: ReturnType<typeof pose>[], transitions: boolean) {
  return {
    id: 'flow',
    type: 'phone',
    durationFrames: 240,
    device: { kind: 'webgl3d', finish: 'natural-titanium' },
    entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
    layout: { '16x9': { cx: 960, cy: 950, height: 1860 } },
    poses,
    screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'girls-mountain-weekend', animate: true }],
    screenStartFrame: 0,
    background: { kind: 'color', color: '#FFFFFF' },
    ...(transitions
      ? {
          inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8 },
          outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 10 },
        }
      : {}),
  };
}

/** 24 + 240 + 48 = 312 frames on a 960px timeline → 3 px per frame. */
function makeOverlappingProject(): Project {
  return parseProject({
    ...createEmptyProject('timeline-lanes-test'),
    formats: ['16x9'],
    beats: [
      card('intro', 24),
      phoneBeat(
        [pose('start', 0, 0), pose('arrive', 0, 44), pose('glide', 64, 40), pose('pull-back', 180, 51), pose('fade', 221, 10)],
        true,
      ),
      card('outro', 48),
    ],
    deviceOverlays: [
      {
        id: 'phone-a',
        label: 'Phone A',
        enabled: true,
        startFrame: 100,
        durationFrames: 100,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 32, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
        poses: [pose('glide', 17, 270)],
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 0,
      },
    ],
  });
}

function makeNonOverlappingProject(): Project {
  return parseProject({
    ...createEmptyProject('timeline-lanes-flat-test'),
    formats: ['16x9'],
    beats: [card('intro', 24), phoneBeat([pose('arrive', 20, 40), pose('glide', 120, 40)], false), card('outro', 48)],
  });
}

describe('Timeline sub-pill lanes: overlapping items stack into separate, clickable lanes', () => {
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
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    globalThis.ResizeObserver = origResizeObserver;
    if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
    else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  });

  const render = (project: Project) => {
    setState({
      project,
      projectKey: project.id,
      frame: 0,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection: { beatId: 'flow' },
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
  };
  const el = (testId: string) => {
    const found = host.querySelector<HTMLDivElement>(`[data-testid="${testId}"]`);
    expect(found, testId).not.toBeNull();
    return found!;
  };
  const top = (testId: string) => parseFloat(el(testId).style.top);
  const click = (testId: string) =>
    act(() => {
      el(testId).dispatchEvent(pointer('pointerdown', 100));
      window.dispatchEvent(pointer('pointerup', 100));
    });

  it('gives overlapping beat pills their own lanes, shares a lane when free, and keeps each one selectable', () => {
    render(makeOverlappingProject());

    const startTop = top('pose-flow-start');
    // The point pose, the range pose and the lens-warp pill all begin on frame 0: three lanes, 17px apart.
    expect(top('pose-flow-arrive')).toBe(startTop + 17);
    expect(top('transition-in-flow')).toBe(startTop + 34);
    // A later pose with nothing under it reuses the first lane.
    expect(top('pose-flow-glide')).toBe(startTop);
    // Glide-through tail: pull-back, fade-through and the out transition overlap.
    expect(new Set([top('pose-flow-pull-back'), top('pose-flow-fade'), top('transition-out-flow')]).size).toBe(3);

    const before = ['pose-flow-start', 'pose-flow-arrive', 'transition-in-flow', 'pose-flow-fade'].map(top);
    click('pose-flow-start');
    expect(getState().selection).toMatchObject({ beatId: 'flow', poseId: 'start' });
    click('pose-flow-fade');
    expect(getState().selection).toMatchObject({ beatId: 'flow', poseId: 'fade' });
    click('transition-in-flow');
    expect(getState().selection.beatId).toBe('flow');
    expect(getState().selection.poseId).toBeUndefined();
    // Selection never reflows lanes.
    expect(['pose-flow-start', 'pose-flow-arrive', 'transition-in-flow', 'pose-flow-fade'].map(top)).toEqual(before);
  });

  it('stacks a device overlay entrance and its overlapping pose, growing only that device lane', () => {
    render(makeOverlappingProject());
    expect(top('pose-phone-a-glide')).toBe(top('entrance-phone-a') + 17);
    // One clip row + two sub-pill lanes: 34 + 10 + (18 + 17 + 2).
    expect(el('device-track-header').style.height).toBe('81px');

    click('entrance-phone-a');
    expect(getState().selection).toMatchObject({ deviceOverlayId: 'phone-a', entrance: true });
    click('pose-phone-a-glide');
    expect(getState().selection).toMatchObject({ deviceOverlayId: 'phone-a', poseId: 'glide' });
  });

  it('moves only the dragged pill between lanes; the pill it lands on stays put', () => {
    render(makeOverlappingProject());
    const glideTop = top('pose-flow-glide');
    const pullBackTop = top('pose-flow-pull-back');
    expect(glideTop).toBe(pullBackTop);

    // Drag glide (64–104) 100 frames right so it overlaps pull-back (180–231).
    act(() => {
      el('pose-flow-glide').dispatchEvent(pointer('pointerdown', 400));
      window.dispatchEvent(pointer('pointermove', 550));
      window.dispatchEvent(pointer('pointermove', 700));
      window.dispatchEvent(pointer('pointerup', 700));
    });
    const flow = getState().project!.beats[1] as PhoneBeat;
    expect(flow.poses![2]).toMatchObject({ id: 'glide', startFrame: 164, durationFrames: 40 });
    expect(top('pose-flow-pull-back')).toBe(pullBackTop);
    expect(top('pose-flow-glide')).not.toBe(pullBackTop);
  });

  it('keeps the original single-row look when nothing overlaps', () => {
    render(makeNonOverlappingProject());
    expect(top('pose-flow-arrive')).toBe(top('pose-flow-glide'));
    const beatsHeader = [...host.querySelectorAll<HTMLDivElement>('[data-testid="timeline-track-headers"] div')].find(
      (d) => d.textContent === 'Beats',
    );
    expect(beatsHeader?.style.height).toBe('72px');
  });
});
