import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../components/ui/tooltip';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { select } from '../actions';
import { getState, setState } from '../store';
import { Timeline } from './Timeline';

function pointer(
  type: string,
  init: { button?: number; buttons?: number; clientX?: number; clientY?: number; pointerId?: number } = {},
): Event {
  const options = {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1),
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    pointerId: init.pointerId ?? 1,
  };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== options.pointerId) {
    Object.defineProperty(ev, 'pointerId', { value: options.pointerId });
  }
  return ev;
}

function makeSpacePayoffProject() {
  const base = createEmptyProject('shared-spaces-poses-test');
  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    beats: [
      {
        id: 'intro-card',
        label: 'Intro',
        type: 'card',
        durationFrames: 24,
        text: 'Mountain weekend',
        background: '#FFFFFF',
        color: '#111112',
      },
      {
        id: 'space-payoff',
        label: 'Space payoff',
        type: 'phone',
        durationFrames: 120,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        // Deliberately no entrance, no punchIn, no transitions — only a pose!
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: {
          '16x9': { cx: 960, cy: 950, height: 1860 },
        },
        poses: [
          {
            id: 'pan-to-hikes',
            startFrame: 48,
            durationFrames: 36,
            easing: 'easeInOutCubic',
            layout: {
              '16x9': { cx: 960, cy: 255, height: 1860 },
            },
          },
        ],
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'girls-mountain-weekend', animate: true }],
        screenStartFrame: 0,
        background: { kind: 'color', color: '#FFFFFF' },
      },
    ],
  });
}

describe('Timeline PhoneBeat poses: pills, drag/trim, WYSIWYG seek, and Backspace/Delete', () => {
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

    const project = makeSpacePayoffProject();
    setState({
      project,
      projectKey: project.id,
      frame: 30,
      playing: false,
      format: '16x9',
      locale: 'en-US',
      selection: { beatId: 'space-payoff' },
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

  it('renders interactive pose pill on PhoneTrack even when beat has no entrance/punchIn, and clicking seeks to settled frame', () => {
    renderTimeline();

    const pill = host.querySelector<HTMLDivElement>('[data-testid="pose-space-payoff-pan-to-hikes"]');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain('Pose');
    expect(host.querySelector('[data-testid="pose-space-payoff-pan-to-hikes-in"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="pose-space-payoff-pan-to-hikes-out"]')).not.toBeNull();

    // Click without dragging: selects pose and seeks to beatStart (24) + startFrame (48) + durationFrames (36) = 108
    act(() => {
      pill!.dispatchEvent(pointer('pointerdown', { clientX: 200 }));
      window.dispatchEvent(pointer('pointerup', { clientX: 200 }));
    });

    expect(getState().selection).toMatchObject({
      beatId: 'space-payoff',
      poseId: 'pan-to-hikes',
    });
    expect(getState().frame).toBe(24 + 48 + 36);
  });

  it('supports dragging pose pill to move startFrame and dragging edges to trim duration', () => {
    renderTimeline();

    const pill = host.querySelector<HTMLDivElement>('[data-testid="pose-space-payoff-pan-to-hikes"]')!;
    const outHandle = host.querySelector<HTMLDivElement>('[data-testid="pose-space-payoff-pan-to-hikes-out"]')!;

    // Drag body right to shift startFrame forward
    act(() => {
      pill.dispatchEvent(pointer('pointerdown', { clientX: 200 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 260, buttons: 1 }));
      window.dispatchEvent(pointer('pointerup', { clientX: 260 }));
    });

    const movedPose = (getState().project!.beats[1] as PhoneBeat).poses![0]!;
    expect(movedPose.startFrame).toBeGreaterThan(48);
    expect(movedPose.durationFrames).toBe(36);

    // Drag out handle right to extend durationFrames
    const startAfterMove = movedPose.startFrame;
    act(() => {
      outHandle.dispatchEvent(pointer('pointerdown', { clientX: 300 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 350, buttons: 1 }));
      window.dispatchEvent(pointer('pointerup', { clientX: 350 }));
    });

    const trimmedPose = (getState().project!.beats[1] as PhoneBeat).poses![0]!;
    expect(trimmedPose.startFrame).toBe(startAfterMove);
    expect(trimmedPose.durationFrames).toBeGreaterThan(36);
  });

  it('deletes ONLY the selected pose (not the PhoneBeat) on Backspace/Delete, and deletes the beat when no pose is selected', () => {
    renderTimeline();

    const scrollContainer = host.querySelector<HTMLDivElement>('[tabindex="0"]')!;
    expect(scrollContainer).not.toBeNull();

    // Select the pose on space-payoff
    act(() => {
      select({ beatId: 'space-payoff', poseId: 'pan-to-hikes' });
    });
    expect(getState().selection).toMatchObject({ beatId: 'space-payoff', poseId: 'pan-to-hikes' });

    // Backspace deletes ONLY pan-to-hikes — space-payoff beat survives!
    act(() => {
      scrollContainer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    });

    const beatsAfterPoseDel = getState().project!.beats;
    expect(beatsAfterPoseDel.map((b) => b.id)).toEqual(['intro-card', 'space-payoff']);
    expect((beatsAfterPoseDel[1] as PhoneBeat).poses).toBeUndefined();
    expect(getState().selection.beatId).toBe('space-payoff');
    expect(getState().selection.poseId).toBeUndefined();

    // Second Delete with no poseId selected now deletes the beat itself
    act(() => {
      scrollContainer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    });
    expect(getState().project!.beats.map((b) => b.id)).toEqual(['intro-card']);
  });
});
