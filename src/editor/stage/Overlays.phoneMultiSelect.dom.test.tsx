import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import { parseProject } from '../../engine/schema';
import { undo } from '../actions';
import { getState, setState } from '../store';
import { StageOverlays } from './Overlays';

function pointer(type: string, init: { clientX?: number; clientY?: number; shiftKey?: boolean; altKey?: boolean } = {}): Event {
  const options = {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    pointerId: 1,
  };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== 1) Object.defineProperty(ev, 'pointerId', { value: 1 });
  return ev;
}

function phone(id: string, cx: number) {
  return {
    id,
    label: `Phone ${id.toUpperCase()}`,
    enabled: true,
    startFrame: 0,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
    layout: { '16x9': { cx, cy: 540, height: 800 } },
    screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
    screenStartFrame: 0,
  };
}

describe('StageOverlays phone multi-select: shift-click on canvas and group drag', () => {
  let host: HTMLDivElement;
  let root: Root;
  const origCssEscape = globalThis.CSS?.escape;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom lacks CSS.escape, which the end card's text measurement uses
    if (!globalThis.CSS) (globalThis as { CSS?: { escape: (s: string) => string } }).CSS = { escape: (s: string) => s };
    else if (!globalThis.CSS.escape) globalThis.CSS.escape = (s: string) => s;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = parseProject({
      ...createEmptyProject('stage-multi-phone-test'),
      formats: ['16x9'],
      beats: [{ id: 'end-card', type: 'card', durationFrames: 120, text: 'End', background: '#FFFFFF', color: '#111112' }],
      deviceOverlays: [phone('a', 600), phone('b', 1300)],
    });
    setState({
      project,
      projectKey: project.id,
      frame: 30,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection: { beatId: 'end-card' },
      selectedLineIds: [],
      bubbleBoxes: [],
      past: [],
      future: [],
    });
    const format = getFormat('16x9');
    act(() => {
      root.render(
        <div style={{ position: 'relative', width: format.width / 2, height: format.height / 2 }}>
          <StageOverlays scale={0.5} format={format} />
        </div>,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    if (origCssEscape && globalThis.CSS) globalThis.CSS.escape = origCssEscape;
  });

  const rect = (id: string) => host.querySelector<SVGRectElement>(`[data-testid="overlay-device-${id}"]`)!;
  const press = (id: string, init: { shiftKey?: boolean } = {}) =>
    act(() => {
      rect(id).dispatchEvent(pointer('pointerdown', { clientX: 100, clientY: 100, ...init }));
      window.dispatchEvent(pointer('pointerup', { clientX: 100, clientY: 100, ...init }));
    });
  const centers = () => getState().project!.deviceOverlays!.map((o) => [o.layout['16x9']!.cx, o.layout['16x9']!.cy]);

  it('shift-click builds the group, outlines both phones, and shows a group box with a count chip', () => {
    press('a');
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });
    expect(host.querySelector('[data-testid="overlay-device-a-resize"]')).not.toBeNull();

    press('b', { shiftKey: true });
    expect(getState().selection).toEqual({ deviceOverlayId: 'b', deviceOverlayIds: ['a', 'b'] });
    expect(rect('a').hasAttribute('data-selected')).toBe(true);
    expect(rect('b').hasAttribute('data-selected')).toBe(true);
    expect(host.querySelector('[data-testid="overlay-device-group-bounds"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="overlay-selection-chip"]')?.textContent).toBe('2 phones');
    // per-phone resize handles only make sense for one phone
    expect(host.querySelector('[data-testid$="-resize"]')).toBeNull();
  });

  it('dragging one selected phone moves every selected phone by the same amount, as one undo step', () => {
    press('a');
    press('b', { shiftKey: true });

    act(() => {
      rect('a').dispatchEvent(pointer('pointerdown', { clientX: 100, clientY: 100 }));
      window.dispatchEvent(pointer('pointermove', { clientX: 120, clientY: 110, altKey: true }));
      window.dispatchEvent(pointer('pointermove', { clientX: 140, clientY: 120, altKey: true }));
      window.dispatchEvent(pointer('pointerup', { clientX: 140, clientY: 120, altKey: true }));
    });
    expect(centers()).toEqual([
      [680, 580],
      [1380, 580],
    ]);
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'b']);
    expect(getState().past).toHaveLength(1);

    act(() => undo());
    expect(centers()).toEqual([
      [600, 540],
      [1300, 540],
    ]);
  });

  it('a click without dragging on a group member selects just that phone', () => {
    press('a');
    press('b', { shiftKey: true });
    press('a');
    expect(getState().selection).toEqual({ deviceOverlayId: 'a' });
    expect(rect('b').hasAttribute('data-selected')).toBe(false);
  });
});
