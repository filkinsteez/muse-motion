import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { getState, setState } from '../store';
import { phoneView, scaleHeightFromCornerDrag, StageOverlays } from './Overlays';

function pointer(
  type: string,
  init: { button?: number; buttons?: number; clientX?: number; clientY?: number; pointerId?: number; altKey?: boolean } = {},
): Event {
  const options = {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1),
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    altKey: init.altKey ?? false,
    pointerId: init.pointerId ?? 1,
  };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== options.pointerId) {
    Object.defineProperty(ev, 'pointerId', { value: options.pointerId });
  }
  return ev;
}

function makeFramingProject() {
  const base = createEmptyProject('stage-phone-framing-test');
  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    beats: [
      {
        id: 'space-payoff',
        label: 'Space payoff',
        type: 'phone',
        durationFrames: 120,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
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
      {
        id: 'payoff-phone',
        label: 'Date night payoff',
        type: 'phone',
        durationFrames: 96,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: {
          '16x9': { cx: 960, cy: -10, height: 2060 },
        },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 0,
        background: { kind: 'color', color: '#FFFFFF' },
      },
    ],
  });
}

describe('StageOverlays pose-aware PhoneBeat hitbox, drag, and corner resize handle', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = makeFramingProject();
    setState({
      project,
      projectKey: project.id,
      frame: 10,
      playing: false,
      format: '16x9',
      locale: 'en-US',
      selection: { beatId: 'space-payoff' },
      selectedLineIds: [],
      bubbleBoxes: [],
      past: [],
      future: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderOverlays = (scale = 0.5) => {
    const format = getFormat(getState().format);
    act(() => {
      root.render(
        <div style={{ position: 'relative', width: format.width * scale, height: format.height * scale }}>
          <StageOverlays scale={scale} format={format} />
        </div>,
      );
    });
  };

  it('evaluates computePhone3DPose in phoneView across pre-pose, mid-pan, and settled pose frames', () => {
    const project = getState().project!;
    const beat = project.beats[0] as PhoneBeat;
    const format = getFormat('16x9');

    const before = phoneView(project, beat, format, 10);
    expect(before.center.cy).toBe(950);
    expect(before.pose?.activePoseId).toBeNull();

    const mid = phoneView(project, beat, format, 66);
    expect(mid.center.cy).toBeLessThan(950);
    expect(mid.center.cy).toBeGreaterThan(255);
    expect(mid.pose?.activePoseId).toBe('pan-to-hikes');

    const settled = phoneView(project, beat, format, 90);
    expect(settled.center.cy).toBe(255);
    expect(settled.pose?.activePoseId).toBe('pan-to-hikes');
  });

  it('updates beat.layout before a pose starts and updates pose.layout when playhead is in/past active pose', () => {
    // 1. Before pose starts (frame 10): dragging phone edits beat.layout['16x9']
    renderOverlays(0.5);
    const phoneRect = () => host.querySelector<SVGRectElement>('[data-testid="overlay-phone"]')!;
    expect(phoneRect().getAttribute('data-target-pose')).toBeNull();

    act(() => {
      phoneRect().dispatchEvent(pointer('pointerdown', { clientX: 200, clientY: 200 }));
      // scale = 0.5 => +20 client px = +40 frame px (hold Alt to skip center snap)
      window.dispatchEvent(pointer('pointermove', { clientX: 220, clientY: 180, buttons: 1, altKey: true }));
      window.dispatchEvent(pointer('pointerup', { clientX: 220, clientY: 180 }));
    });

    const beatAfterBaseDrag = getState().project!.beats[0] as PhoneBeat;
    expect(beatAfterBaseDrag.layout['16x9']).toEqual({ cx: 1000, cy: 910, height: 1860 });
    expect(beatAfterBaseDrag.poses![0]!.layout!['16x9']).toEqual({ cx: 960, cy: 255, height: 1860 });

    // 2. Past active pose (frame 90, no poseId explicitly selected): dragging phone edits pan-to-hikes.layout['16x9']
    act(() => {
      setState({ frame: 90, selection: { beatId: 'space-payoff' } });
    });
    renderOverlays(0.5);
    expect(phoneRect().getAttribute('data-target-pose')).toBe('pan-to-hikes');

    act(() => {
      phoneRect().dispatchEvent(pointer('pointerdown', { clientX: 200, clientY: 200 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 230, clientY: 170, buttons: 1, altKey: true }));
      window.dispatchEvent(pointer('pointerup', { clientX: 230, clientY: 170 }));
    });

    const beatAfterPoseDrag = getState().project!.beats[0] as PhoneBeat;
    expect(beatAfterPoseDrag.poses![0]!.layout!['16x9']).toEqual({ cx: 1020, cy: 195, height: 1860 });
    // Base layout stayed untouched!
    expect(beatAfterPoseDrag.layout['16x9']).toEqual({ cx: 1000, cy: 910, height: 1860 });
  });

  it('keeps poseId selected when dragging while pose is explicitly selected, and scales height via corner handle', () => {
    // 1. Selected macro PhoneBeat with active pose: corner handle stays clamped inside visible 16x9 frame (<= 1080)
    act(() => {
      setState({ frame: 90, selection: { beatId: 'space-payoff', poseId: 'pan-to-hikes' } });
    });
    renderOverlays(0.5);

    const handle = host.querySelector<SVGRectElement>('[data-testid="overlay-phone-resize"]');
    expect(handle).not.toBeNull();
    expect(handle!.getAttribute('data-target-pose')).toBe('pan-to-hikes');
    const handleY = Number(handle!.getAttribute('y'));
    const handleH = Number(handle!.getAttribute('height'));
    expect(handleY + handleH).toBeLessThanOrEqual(1080);

    // Drag corner handle outward (+40 client px = +80 frame px on both X and Y)
    act(() => {
      handle!.dispatchEvent(pointer('pointerdown', { clientX: 300, clientY: 300 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 340, clientY: 340, buttons: 1 }));
      window.dispatchEvent(pointer('pointerup', { clientX: 340, clientY: 340 }));
    });

    const beatAfterResize = getState().project!.beats[0] as PhoneBeat;
    expect(beatAfterResize.poses![0]!.layout!['16x9']!.height).toBeGreaterThan(1860);
    expect(beatAfterResize.poses![0]!.layout!['16x9']!.cx).toBe(960);
    expect(beatAfterResize.poses![0]!.layout!['16x9']!.cy).toBe(255);
    expect(getState().selection.poseId).toBe('pan-to-hikes');

    // 2. Date Night macro payoff-phone (cy: -10, height: 2060, no poses): corner resize updates beat.layout['16x9'].height
    act(() => {
      setState({ frame: 130, selection: { beatId: 'payoff-phone' } });
    });
    renderOverlays(0.5);

    const payoffHandle = host.querySelector<SVGRectElement>('[data-testid="overlay-phone-resize"]')!;
    expect(payoffHandle).not.toBeNull();
    expect(payoffHandle.getAttribute('data-target-pose')).toBeNull();

    act(() => {
      payoffHandle.dispatchEvent(pointer('pointerdown', { clientX: 300, clientY: 300 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 350, clientY: 350, buttons: 1 }));
      window.dispatchEvent(pointer('pointerup', { clientX: 350, clientY: 350 }));
    });

    const payoffAfter = getState().project!.beats[1] as PhoneBeat;
    expect(payoffAfter.layout['16x9']!.height).toBeGreaterThan(2060);
    expect(payoffAfter.layout['16x9']!.cy).toBe(-10);

    // Unselected phone hides resize handle
    act(() => {
      setState({ selection: { beatId: 'space-payoff' } });
    });
    renderOverlays(0.5);
    expect(host.querySelector('[data-testid="overlay-phone-resize"]')).toBeNull();
    expect(host.querySelector('[data-testid="overlay-phone"]')?.getAttribute('stroke')).toBe('none');
  });

  it('scaleHeightFromCornerDrag scales proportionally along the diagonal and clamps cleanly', () => {
    const grown = scaleHeightFromCornerDrag(1000, 486, 1000, 24.3, 50);
    expect(grown).toBe(1100);
    expect(scaleHeightFromCornerDrag(1000, 486, 1000, -5000, -5000)).toBe(100);
    expect(scaleHeightFromCornerDrag(2060, 1001, 2060, 5000, 5000)).toBe(3200);
  });
});
