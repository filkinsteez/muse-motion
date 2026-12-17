import { act, Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EASINGS, resolveEasing } from '../../engine/easing';
import type { Easing, EasingPreset } from '../../engine/schema';
import { EasingField, type EasingChangeSource } from './EasingPicker';
import { EASING_IDS, easingLabel } from './easingCurve';

// An extra registry entry stands in for an easing added later; it overshoots so the graphs must make room above 1.
vi.mock('../../engine/easing', async (importOriginal) => {
  const actual = await importOriginal<{ EASINGS: Record<string, (t: number) => number> }>();
  const c = 1.70158;
  return {
    ...actual,
    EASINGS: { ...actual.EASINGS, easeOutBackProbe: (t: number) => 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2 },
  };
});

// @react-spectrum/s2's ESM bundle imports raw .css files under jsdom: a listbox stand-in with the same props.
vi.mock('@react-spectrum/s2', () => {
  interface ItemProps {
    id: string;
    textValue?: string;
    children?: ReactNode;
  }
  const PickerItem = ({ children }: ItemProps) => <>{children}</>;
  const Picker = ({
    children,
    selectedKey,
    onSelectionChange,
    'aria-label': ariaLabel,
    'data-testid': testId,
  }: {
    children?: ReactNode;
    selectedKey?: string;
    onSelectionChange?: (key: string | null) => void;
    'aria-label'?: string;
    'data-testid'?: string;
  }) => (
    <div role="listbox" aria-label={ariaLabel} data-testid={testId}>
      {Children.toArray(children)
        .filter(isValidElement)
        .map((item) => {
          const { id, textValue, children: content } = (item as ReactElement<ItemProps>).props;
          return (
            <div
              key={id}
              role="option"
              aria-selected={id === selectedKey}
              aria-label={textValue}
              data-key={id}
              onClick={() => onSelectionChange?.(id)}
            >
              {content}
            </div>
          );
        })}
    </div>
  );
  return { Picker, PickerItem };
});

const PROBE = 'easeOutBackProbe' as Easing;

/** Reads a graph back into (time, progress) pairs through its linear diagonal, which spans (0, 0) → (1, 1). */
function readGraph(svg: Element): { t: number; p: number }[] {
  const diagonal = svg.querySelector('.s2-easing-linear')!;
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(diagonal.getAttribute(a)));
  const d = svg.querySelector('.s2-easing-curve')!.getAttribute('d')!;
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({
    t: (Number(m[1]) - x1) / (x2 - x1),
    p: (Number(m[2]) - y1) / (y2 - y1),
  }));
}

const timingOf = (easing: Easing) => (Object.hasOwn(EASINGS, easing) ? EASINGS[easing as EasingPreset] : resolveEasing(easing));

function expectGraphOf(svg: Element, easing: Easing): void {
  expect(svg.getAttribute('data-easing')).toBe(easing);
  const samples = readGraph(svg);
  expect(samples.length).toBeGreaterThan(30);
  expect(samples[0]!.t).toBeCloseTo(0, 5);
  expect(samples.at(-1)!.t).toBeCloseTo(1, 5);
  for (const { t, p } of samples) expect(p).toBeCloseTo(timingOf(easing)(t), 2);
  const [, , , height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  for (const [, y] of svg.querySelector('.s2-easing-curve')!.getAttribute('d')!.matchAll(/[ML]-?[\d.]+ (-?[\d.]+)/g)) {
    expect(Number(y)).toBeGreaterThanOrEqual(0);
    expect(Number(y)).toBeLessThanOrEqual(height!);
  }
}

describe('EasingField', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onChange = vi.fn<(easing: Easing, source: EasingChangeSource) => void>();

  const renderField = (value: Easing) =>
    act(() => {
      root.render(<EasingField value={value} onChange={onChange} ariaLabel="Entrance easing" testId="entrance-easing" />);
    });
  const options = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')];
  const preview = () => host.querySelector('[data-testid="entrance-easing-graph"] svg')!;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    onChange.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('lists every registered easing, a newly added one included, each with a curve sampled from its function', () => {
    renderField('easeOutQuint');
    const keys = options().map((o) => o.dataset.key as Easing);
    expect([...keys].sort()).toEqual(Object.keys(EASINGS).sort());
    expect(keys).toEqual([...EASING_IDS]);
    expect(keys).toContain(PROBE);
    expect(keys.at(-1)).toBe('linear');

    for (const option of options()) {
      const easing = option.dataset.key as Easing;
      const thumb = option.querySelector('svg.s2-easing-graph-thumb')!;
      expect(thumb.getAttribute('aria-hidden')).toBe('true');
      expectGraphOf(thumb, easing);
      expect(option.querySelector('[data-slot="label"]')!.textContent).toBe(easingLabel(easing));
      expect(option.getAttribute('aria-label')).toBe(easingLabel(easing));
    }
    expect(options().map((o) => o.textContent)).toEqual(expect.arrayContaining(['Ease in-out cubic', 'Ease out back probe', 'Linear']));
    expect(options().find((o) => o.getAttribute('aria-selected') === 'true')?.dataset.key).toBe('easeOutQuint');
  });

  it('graphs the selected easing below the picker and swaps curves without resizing', () => {
    renderField('easeOutQuint');
    const before = preview();
    expectGraphOf(before, 'easeOutQuint');
    const box = ['viewBox', 'width', 'height'].map((a) => before.getAttribute(a));

    renderField('easeInCubic');
    const after = preview();
    expect(after).toBe(before);
    expectGraphOf(after, 'easeInCubic');
    expect(['viewBox', 'width', 'height'].map((a) => after.getAttribute(a))).toEqual(box);

    // The hover dot replays the same function as a CSS linear() timing curve.
    const timing = (after as SVGElement).style.getPropertyValue('--easing-timing');
    const stops = /^linear\((.*)\)$/.exec(timing)![1]!.split(',').map(Number);
    expect(stops[0]).toBe(0);
    expect(stops.at(-1)).toBe(1);
    expect(stops[(stops.length - 1) / 2]).toBeCloseTo(EASINGS.easeInCubic(0.5), 4);
  });

  it('commits the picked easing, including a newly registered one', () => {
    renderField('easeOutQuint');
    act(() => options().find((o) => o.dataset.key === PROBE)!.click());
    expect(onChange).toHaveBeenLastCalledWith(PROBE, 'preset');
    act(() => options().find((o) => o.dataset.key === 'linear')!.click());
    expect(onChange).toHaveBeenLastCalledWith('linear', 'preset');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  /** Graph units per unit of time and of progress, read off the linear diagonal from (0, 0) to (1, 1). */
  const scale = () => {
    const diagonal = preview().querySelector('.s2-easing-linear')!;
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(diagonal.getAttribute(a)));
    return { t: x2! - x1!, p: y1! - y2! };
  };
  const knob = (handle: 1 | 2) => preview().querySelector<SVGGElement>(`.s2-easing-handle[data-handle="${handle}"]`)!;
  const knobAt = (handle: 1 | 2) => {
    const c = knob(handle).querySelector('.s2-easing-handle-knob')!;
    return { x: Number(c.getAttribute('cx')), y: Number(c.getAttribute('cy')) };
  };
  const values = () => [...host.querySelectorAll<HTMLInputElement>('[data-testid="entrance-easing-values"] input')];

  /** Lays the preview out 1:1 in client pixels, as it is in the 185px-wide inspector column. */
  const layOut = () => {
    const svg = preview();
    const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, x: 0, y: 0, width: width!, height: height!, right: width!, bottom: height!, toJSON: () => ({}) });
  };

  function pointer(type: string, clientX: number, clientY: number, buttons = 1): Event {
    const init = { bubbles: true, cancelable: true, button: 0, buttons, clientX, clientY, pointerId: 7, isPrimary: true };
    const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, init) : new MouseEvent(type, init);
    if ((ev as PointerEvent).pointerId !== 7) Object.defineProperty(ev, 'pointerId', { value: 7 });
    return ev;
  }

  const drag = (handle: 1 | 2, moves: { dt: number; dp: number }[]) => {
    const target = knob(handle);
    const start = knobAt(handle);
    const { t, p } = scale();
    act(() => target.dispatchEvent(pointer('pointerdown', start.x, start.y)));
    for (const m of moves) act(() => target.dispatchEvent(pointer('pointermove', start.x + m.dt * t, start.y - m.dp * p)));
    act(() => target.dispatchEvent(pointer('pointerup', start.x, start.y, 0)));
  };

  function typeInto(input: HTMLInputElement, text: string): void {
    act(() => input.focus());
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it("draws P1 and P2 handles at a preset's bezier shape, tied to the curve's endpoints, with its values below", () => {
    renderField('easeOutCubic');
    const { t, p } = scale();
    const diagonal = preview().querySelector('.s2-easing-linear')!;
    const origin = { x: Number(diagonal.getAttribute('x1')), y: Number(diagonal.getAttribute('y1')) };
    expect(knobAt(1).x).toBeCloseTo(origin.x + 0.33 * t, 6);
    expect(knobAt(1).y).toBeCloseTo(origin.y - 1 * p, 6);
    expect(knobAt(2).x).toBeCloseTo(origin.x + 0.68 * t, 6);
    const lines = [...preview().querySelectorAll('.s2-easing-handle-line')].map((l) => ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a))));
    expect(lines).toHaveLength(2);
    expect(lines[0]!.slice(0, 2)).toEqual([origin.x, origin.y]);
    expect(lines[0]!.slice(2)).toEqual([knobAt(1).x, knobAt(1).y]);
    expect(lines[1]!.slice(2)).toEqual([knobAt(2).x, knobAt(2).y]);
    expect(values().map((v) => v.value)).toEqual(['0.33', '1.00', '0.68', '1.00']);
    expect(values().map((v) => v.getAttribute('aria-label'))).toEqual(['Easing P1 x', 'Easing P1 y', 'Easing P2 x', 'Easing P2 y']);
    expect(host.querySelector('[data-testid="entrance-easing-values"]')!.classList).toContain('s2-easing-values-preset');
  });

  it("dragging a preset's handle turns it into a custom curve that starts from the preset's shape", () => {
    renderField('easeOutQuint');
    layOut();
    // a press without a move changes nothing
    act(() => knob(1).dispatchEvent(pointer('pointerdown', knobAt(1).x, knobAt(1).y)));
    act(() => knob(1).dispatchEvent(pointer('pointerup', knobAt(1).x, knobAt(1).y, 0)));
    expect(onChange).not.toHaveBeenCalled();

    drag(1, [
      { dt: 0.05, dp: -0.05 },
      { dt: 0.1, dp: -0.1 },
    ]);
    expect(onChange.mock.calls).toEqual([
      ['cubic-bezier(0.27, 0.95, 0.36, 1)', 'curve'],
      ['cubic-bezier(0.32, 0.9, 0.36, 1)', 'curve'],
    ]);
    expect(knob(1).hasAttribute('data-active')).toBe(false);
  });

  it('keeps time on 0..1 and lets a handle overshoot only to -0.5..1.5 while dragging', () => {
    renderField('cubic-bezier(0.25, 0.1, 0.25, 1)');
    layOut();
    drag(2, [{ dt: 2, dp: 3 }]);
    expect(onChange).toHaveBeenLastCalledWith('cubic-bezier(0.25, 0.1, 1, 1.5)', 'curve');
    drag(1, [{ dt: -2, dp: -3 }]);
    expect(onChange).toHaveBeenLastCalledWith('cubic-bezier(0, -0.5, 0.25, 1)', 'curve');
  });

  it('lists a custom curve as "Custom" with its own thumbnail, and picking a preset replaces it', () => {
    const curve = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    renderField(curve);
    const custom = options()[0]!;
    expect(custom.dataset.key).toBe('custom');
    expect(custom.getAttribute('aria-selected')).toBe('true');
    expect(custom.getAttribute('aria-label')).toBe('Custom');
    expectGraphOf(custom.querySelector('svg.s2-easing-graph-thumb')!, curve);
    expect(preview().getAttribute('data-easing')).toBe(curve);
    expect(values().map((v) => v.value)).toEqual(['0.34', '1.56', '0.64', '1.00']);
    expect(host.querySelector('[data-testid="entrance-easing-values"]')!.classList).not.toContain('s2-easing-values-preset');

    act(() => custom.click());
    expect(onChange).not.toHaveBeenCalled();
    act(() => options().find((o) => o.dataset.key === 'easeInOutCubic')!.click());
    expect(onChange).toHaveBeenLastCalledWith('easeInOutCubic', 'preset');

    renderField('easeInOutCubic');
    expect(options().map((o) => o.dataset.key)).not.toContain('custom');
  });

  it('types one value, pastes a whole curve, and Escape cancels', () => {
    renderField('cubic-bezier(0.25, 0.1, 0.25, 1)');
    typeInto(values()[1]!, '1.2');
    act(() => values()[1]!.blur());
    expect(onChange).toHaveBeenLastCalledWith('cubic-bezier(0.25, 1.2, 0.25, 1)', 'curve');

    typeInto(values()[0]!, 'cubic-bezier(0.34, 1.56, 0.64, 1)');
    act(() => values()[0]!.blur());
    expect(onChange).toHaveBeenLastCalledWith('cubic-bezier(0.34, 1.56, 0.64, 1)', 'curve');

    typeInto(values()[3]!, '9');
    act(() => values()[3]!.blur());
    expect(onChange).toHaveBeenLastCalledWith('cubic-bezier(0.25, 0.1, 0.25, 2)', 'curve');

    onChange.mockClear();
    typeInto(values()[2]!, '0.9');
    act(() => values()[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(onChange).not.toHaveBeenCalled();
    expect(values()[2]!.value).toBe('0.25');

    // focusing without typing never writes the shown value back
    act(() => values()[0]!.focus());
    act(() => values()[0]!.blur());
    expect(onChange).not.toHaveBeenCalled();
  });
});
