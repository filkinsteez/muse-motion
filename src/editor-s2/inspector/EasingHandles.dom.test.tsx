import { act, Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { undo } from '../../editor/actions';
import { installShortcuts } from '../../editor/shortcuts';
import { getState, setState, type Selection } from '../../editor/store';
import { InspectorS2 } from './InspectorS2';

// @react-spectrum/s2's ESM bundle imports raw .css files under jsdom: stand-ins with the props these inspectors use.
vi.mock('@react-spectrum/s2', () => {
  const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const ActionButton = ({ children, onPress, 'data-testid': testId }: { children?: ReactNode; onPress?: () => void; 'data-testid'?: string }) => (
    <button type="button" data-testid={testId} onClick={onPress}>
      {children}
    </button>
  );
  interface ItemProps {
    id: string;
    textValue?: string;
    children?: ReactNode;
  }
  const Picker = ({
    children,
    selectedKey,
    onSelectionChange,
    'data-testid': testId,
  }: {
    children?: ReactNode;
    selectedKey?: string | null;
    onSelectionChange?: (key: string) => void;
    'data-testid'?: string;
  }) => (
    <div role="listbox" data-testid={testId} data-selected={selectedKey ?? 'none'}>
      {Children.toArray(children)
        .filter(isValidElement)
        .map((item) => {
          const { id, textValue } = (item as ReactElement<ItemProps>).props;
          return (
            <div key={id} role="option" aria-label={textValue} data-key={id} onClick={() => onSelectionChange?.(id)}>
              {textValue}
            </div>
          );
        })}
    </div>
  );
  return {
    Accordion: pass,
    AccordionItem: pass,
    AccordionItemHeader: pass,
    AccordionItemPanel: pass,
    AccordionItemTitle: pass,
    ActionButton,
    ColorSwatch: pass,
    ColorSwatchPicker: pass,
    Menu: pass,
    MenuItem: pass,
    MenuTrigger: pass,
    Picker,
    PickerItem: pass,
    SegmentedControl: pass,
    SegmentedControlItem: pass,
    Switch: pass,
    Tab: pass,
    TabList: pass,
    TabPanel: pass,
    Tabs: pass,
  };
});

function overlay(id: string, startFrame: number, easing: string) {
  return {
    id,
    label: `Phone ${id.toUpperCase()}`,
    startFrame,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing },
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
  };
}

function makeProject() {
  return parseProject({
    ...createEmptyProject('easing-handles-test'),
    formats: ['16x9'],
    beats: [
      {
        id: 'phone',
        label: 'Phone',
        type: 'phone',
        durationFrames: 120,
        device: { kind: 'webgl3d', finish: 'cobalt' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 540, height: 1600 } },
        poses: [{ id: 'pose-1', startFrame: 48, durationFrames: 36, easing: 'easeInOutCubic', yawDeg: 12 }],
      },
      { id: 'end-card', type: 'card', durationFrames: 240, text: 'End', background: '#FFFFFF', color: '#111112' },
    ],
    deviceOverlays: [overlay('a', 160, 'easeOutQuint'), overlay('b', 180, 'easeOutQuint'), overlay('c', 200, 'easeInOutSine')],
  });
}

function pointer(type: string, clientX: number, clientY: number, buttons = 1): Event {
  const init = { bubbles: true, cancelable: true, button: 0, buttons, clientX, clientY, pointerId: 3, isPrimary: true };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, init) : new MouseEvent(type, init);
  if ((ev as PointerEvent).pointerId !== 3) Object.defineProperty(ev, 'pointerId', { value: 3 });
  if ((ev as PointerEvent).isPrimary !== true) Object.defineProperty(ev, 'isPrimary', { value: true });
  return ev;
}

describe('easing handles in the inspectors: live, WYSIWYG, one undo step per drag', () => {
  let host: HTMLDivElement;
  let root: Root;
  let uninstall: () => void;

  const show = (selection: Selection, frame: number) => {
    const project = makeProject();
    setState({
      project,
      projectKey: project.id,
      frame,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection,
      selectedLineIds: [],
      past: [],
      future: [],
    });
    act(() => root.render(<InspectorS2 />));
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    uninstall = installShortcuts();
  });

  afterEach(() => {
    uninstall();
    act(() => root.unmount());
    host.remove();
  });

  const field = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  const options = (testId: string) => [...field(testId).querySelectorAll<HTMLElement>('[role="option"]')];

  /** Drags handle P1 or P2 of the field's graph by (dt, dp) in curve units, through two intermediate moves. */
  const dragHandle = (testId: string, handle: 1 | 2, dt: number, dp: number) => {
    const svg = field(`${testId}-graph`).querySelector('svg')!;
    const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, x: 0, y: 0, width: width!, height: height!, right: width!, bottom: height!, toJSON: () => ({}) });
    const diagonal = svg.querySelector('.s2-easing-linear')!;
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(diagonal.getAttribute(a)));
    const target = svg.querySelector<SVGGElement>(`.s2-easing-handle[data-handle="${handle}"]`)!;
    const knob = target.querySelector('.s2-easing-handle-knob')!;
    const start = { x: Number(knob.getAttribute('cx')), y: Number(knob.getAttribute('cy')) };
    act(() => target.dispatchEvent(pointer('pointerdown', start.x, start.y)));
    for (const k of [0.3, 0.7, 1]) {
      act(() => target.dispatchEvent(pointer('pointermove', start.x + k * dt * (x2! - x1!), start.y - k * dp * (y1! - y2!))));
    }
    act(() => target.dispatchEvent(pointer('pointerup', start.x, start.y, 0)));
  };

  const phoneBeat = () => getState().project!.beats.find((b): b is PhoneBeat => b.id === 'phone')!;

  it('reshapes a pose live as one undo step, seeking into the move; picking a preset replaces the custom curve', () => {
    show({ beatId: 'phone', poseId: 'pose-1' }, 0);
    expect(field('pose-easing').getAttribute('data-selected')).toBe('easeInOutCubic');

    dragHandle('pose-easing', 1, 0.1, 0.2);
    expect(phoneBeat().poses![0]!.easing).toBe('cubic-bezier(0.75, 0.2, 0.35, 1)');
    expect(getState().past).toHaveLength(1);
    // the playhead was before the pose; it now sits mid-move so the reshaped curve shows on the canvas
    expect(getState().frame).toBe(48 + 18);
    expect(field('pose-easing').getAttribute('data-selected')).toBe('custom');
    expect(options('pose-easing')[0]!.getAttribute('aria-label')).toBe('Custom');

    act(() => undo());
    expect(phoneBeat().poses![0]!.easing).toBe('easeInOutCubic');
    expect(getState().past).toHaveLength(0);

    dragHandle('pose-easing', 2, -0.1, 0);
    expect(phoneBeat().poses![0]!.easing).toBe('cubic-bezier(0.65, 0, 0.25, 1)');
    act(() => options('pose-easing').find((o) => o.dataset.key === 'easeOutCubic')!.click());
    expect(phoneBeat().poses![0]!.easing).toBe('easeOutCubic');
    expect(getState().past).toHaveLength(2);
    expect(options('pose-easing').map((o) => o.dataset.key)).not.toContain('custom');
  });

  it("reshapes a phone's entrance and seeks halfway into it", () => {
    show({ beatId: 'phone', entrance: true }, 100);
    dragHandle('entrance-easing', 1, 0.2, -0.5);
    expect(phoneBeat().entrance.easing).toBe('cubic-bezier(0.42, 0.5, 0.36, 1)');
    expect(getState().past).toHaveLength(1);
    expect(getState().frame).toBe(12);
  });

  it("applies a drag to every selected phone, starting from the first phone's curve when they differ", () => {
    show({ deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] }, 0);
    expect(field('multi-phone-entrance-easing').getAttribute('data-selected')).toBe('none');

    dragHandle('multi-phone-entrance-easing', 2, 0.2, -0.3);
    const easings = () => getState().project!.deviceOverlays!.map((o) => o.entrance.easing);
    expect(easings()).toEqual(Array(3).fill('cubic-bezier(0.22, 1, 0.56, 0.7)'));
    expect(getState().past).toHaveLength(1);
    expect(getState().frame).toBeGreaterThanOrEqual(160);
    expect(getState().frame).toBeLessThanOrEqual(184);
    expect(field('multi-phone-entrance-easing').getAttribute('data-selected')).toBe('custom');

    act(() => undo());
    expect(easings()).toEqual(['easeOutQuint', 'easeOutQuint', 'easeInOutSine']);
  });
});
