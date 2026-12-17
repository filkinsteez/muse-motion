import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject } from '../../engine/schema';
import { undo } from '../../editor/actions';
import { getState, setState } from '../../editor/store';
import { InspectorS2 } from './InspectorS2';

interface SliderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

const { sliders } = vi.hoisted(() => ({ sliders: new Map<string, SliderProps>() }));

// DialKit's slider scrubs from pointer geometry jsdom doesn't have; record its props so tests can drive onChange.
vi.mock('dialkit', () => ({
  Slider: (props: SliderProps) => {
    sliders.set(props.label, props);
    return <div data-slider={props.label} data-value={props.value} />;
  },
}));

// @react-spectrum/s2's ESM bundle imports raw .css files under Node/jsdom
vi.mock('@react-spectrum/s2', () => {
  const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const ActionButton = ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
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
    Picker: pass,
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

describe('MultiPhoneInspectorS2 Timing dial: proportional group retime', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    sliders.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = parseProject({
      ...createEmptyProject('multi-phone-retime-test'),
      formats: ['16x9'],
      beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
      deviceOverlays: [phone('a', 40), phone('b', 60), phone('c', 80)],
    });
    setState({
      project,
      projectKey: project.id,
      frame: 0,
      playing: false,
      format: '16x9',
      locale: project.defaultLocale,
      selection: { deviceOverlayId: 'a', deviceOverlayIds: ['a', 'b', 'c'] },
      selectedLineIds: [],
      past: [],
      future: [],
    });
    act(() => root.render(<InspectorS2 />));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const timing = () => sliders.get('Timing')!;
  const spans = () => getState().project!.deviceOverlays!.map((o) => [o.startFrame, o.durationFrames]);
  const releasePointer = () =>
    act(async () => {
      window.dispatchEvent(new Event('pointerup'));
      await new Promise((resolve) => setTimeout(resolve, 5));
    });

  it('scrubbing retimes every phone around the group start, merging into one undo step and seeking to show them', () => {
    expect(timing().value).toBe(100);
    act(() => timing().onChange(90));
    act(() => timing().onChange(80));

    // each change rescales the timing the scrub started from, not the previous step
    expect(spans()).toEqual([
      [40, 96],
      [56, 96],
      [72, 96],
    ]);
    expect(getState().project!.deviceOverlays!.map((o) => o.entrance.durationFrames)).toEqual([19, 19, 19]);
    expect(timing().value).toBe(80);
    expect(getState().past).toHaveLength(1);
    expect(host.querySelector('[data-testid="multi-phone-span"]')?.textContent).toContain('f40–f168');
    expect(getState().frame).toBeGreaterThanOrEqual(91);
    expect(getState().frame).toBeLessThanOrEqual(135);
  });

  it('resets to 100% when the pointer is released, so the next scrub starts from the new timing', async () => {
    act(() => timing().onChange(80));
    await releasePointer();
    expect(timing().value).toBe(100);

    act(() => timing().onChange(50));
    expect(spans()).toEqual([
      [40, 48],
      [48, 48],
      [56, 48],
    ]);
    expect(getState().past).toHaveLength(2);

    // an undo mid-scrub ends it too: 100% always means the timing on screen
    act(() => undo());
    expect(spans()).toEqual([
      [40, 96],
      [56, 96],
      [72, 96],
    ]);
    expect(timing().value).toBe(100);
  });
});
