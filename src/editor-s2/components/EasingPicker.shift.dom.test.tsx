import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Easing } from '../../engine/schema';
import { EasingField, type EasingChangeSource } from './EasingPicker';

// @react-spectrum/s2's ESM bundle imports raw .css files under jsdom; the menu itself is not under test here.
vi.mock('@react-spectrum/s2', () => ({
  Picker: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  PickerItem: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

describe('EasingField: Shift-drag pulls a handle out in a straight line', () => {
  let host: HTMLDivElement;
  let root: Root;
  let calls: [Easing, EasingChangeSource][];

  function Controlled({ initial }: { initial: Easing }) {
    const [value, setValue] = useState(initial);
    return (
      <EasingField
        value={value}
        onChange={(next, source) => {
          calls.push([next, source]);
          setValue(next);
        }}
        ariaLabel="Pose easing"
        testId="pose-easing"
      />
    );
  }

  const svg = () => host.querySelector<SVGSVGElement>('[data-testid="pose-easing-graph"] svg')!;
  const values = () => [...host.querySelectorAll<HTMLInputElement>('[data-testid="pose-easing-values"] input')].map((i) => i.value);
  const last = () => calls.at(-1)?.[0];

  /** Renders `initial` laid out 1:1 in client pixels and returns pixels per unit of time and of progress. */
  const show = (initial: Easing) => {
    act(() => root.render(<Controlled initial={initial} />));
    const [, , width, height] = svg().getAttribute('viewBox')!.split(' ').map(Number);
    svg().getBoundingClientRect = () => ({ left: 0, top: 0, x: 0, y: 0, width: width!, height: height!, right: width!, bottom: height!, toJSON: () => ({}) });
    const diagonal = svg().querySelector('.s2-easing-linear')!;
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(diagonal.getAttribute(a)));
    return { t: x2! - x1!, p: y1! - y2! };
  };

  function pointer(type: string, clientX: number, clientY: number, shiftKey: boolean, buttons = 1): Event {
    const init = { bubbles: true, cancelable: true, button: 0, buttons, clientX, clientY, shiftKey, pointerId: 5, isPrimary: true };
    const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, init) : new MouseEvent(type, init);
    if ((ev as PointerEvent).pointerId !== 5) Object.defineProperty(ev, 'pointerId', { value: 5 });
    return ev;
  }

  /** Presses a handle, then moves the pointer to offsets (right, up) in pixels from where it was pressed. */
  const drag = (handle: 1 | 2, moves: { right: number; up: number; shift: boolean }[]) => {
    const target = svg().querySelector<SVGGElement>(`.s2-easing-handle[data-handle="${handle}"]`)!;
    const knob = target.querySelector('.s2-easing-handle-knob')!;
    const start = { x: Number(knob.getAttribute('cx')), y: Number(knob.getAttribute('cy')) };
    const seen: (string | undefined)[][] = [];
    act(() => target.dispatchEvent(pointer('pointerdown', start.x, start.y, false)));
    for (const m of moves) {
      act(() => target.dispatchEvent(pointer('pointermove', start.x + m.right, start.y - m.up, m.shift)));
      seen.push([last(), ...values()]);
    }
    act(() => target.dispatchEvent(pointer('pointerup', start.x, start.y, false, 0)));
    return seen;
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    calls = [];
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('keeps the handle on its line while Shift is held, and pressing or releasing Shift mid-drag never jumps', () => {
    const px = show('cubic-bezier(0.2, 0.4, 0.5, 1)');
    // P1's direction from P0 and the perpendicular to it, both in screen pixels (right, up)
    const along = { right: 0.2 * px.t, up: 0.4 * px.p };
    const across = { right: -along.up, up: along.right };
    const at = (a: number, c: number) => ({ right: a * along.right + c * across.right, up: a * along.up + c * across.up });

    const seen = drag(1, [
      // Shift from the first move: twice as long, the sideways half of the move ignored
      { ...at(1, 0.5), shift: true },
      { ...at(0.5, -1), shift: true },
      // released: moves freely from where the handle stopped, though the pointer is now off the line
      { ...at(0.5, -1), right: at(0.5, -1).right + 0.1 * px.t, shift: false },
      // pressed again: locks to the handle's new direction, (0.4, 0.6), from right where it is
      { right: at(0.5, -1).right + 0.1 * px.t + 0.5 * 0.4 * px.t, up: at(0.5, -1).up + 0.5 * 0.6 * px.p, shift: true },
    ]);
    expect(seen).toEqual([
      ['cubic-bezier(0.4, 0.8, 0.5, 1)', '0.40', '0.80', '0.50', '1.00'],
      ['cubic-bezier(0.3, 0.6, 0.5, 1)', '0.30', '0.60', '0.50', '1.00'],
      ['cubic-bezier(0.4, 0.6, 0.5, 1)', '0.40', '0.60', '0.50', '1.00'],
      ['cubic-bezier(0.6, 0.9, 0.5, 1)', '0.60', '0.90', '0.50', '1.00'],
    ]);
    expect(calls.every(([, source]) => source === 'curve')).toBe(true);
    // the graph follows too: P1's knob sits on the latest curve's handle
    const knob = svg().querySelector('.s2-easing-handle[data-handle="1"] .s2-easing-handle-knob')!;
    const diagonal = svg().querySelector('.s2-easing-linear')!;
    expect(Number(knob.getAttribute('cx'))).toBeCloseTo(Number(diagonal.getAttribute('x1')) + 0.6 * px.t, 6);
    expect(Number(knob.getAttribute('cy'))).toBeCloseTo(Number(diagonal.getAttribute('y1')) - 0.9 * px.p, 6);
  });

  it("stops at time 0..1 along the line instead of bending, from P2's anchor at (1, 1)", () => {
    const px = show('cubic-bezier(0.2, 0, 0.6, 0.6)');
    const along = { right: -0.4 * px.t, up: -0.4 * px.p };
    drag(2, [{ right: 3 * along.right, up: 3 * along.up, shift: true }]);
    expect(last()).toBe('cubic-bezier(0.2, 0, 0, 0)');

    drag(2, [{ right: -4 * along.right, up: -4 * along.up, shift: true }]);
    expect(last()).toBe('cubic-bezier(0.2, 0, 1, 1)');
  });

  it('locks a handle sitting on its anchor to the horizontal', () => {
    const px = show('cubic-bezier(0, 0, 0.5, 1)');
    drag(1, [{ right: 0.2 * px.t, up: 0.7 * px.p, shift: true }]);
    expect(last()).toBe('cubic-bezier(0.2, 0, 0.5, 1)');
  });
});
