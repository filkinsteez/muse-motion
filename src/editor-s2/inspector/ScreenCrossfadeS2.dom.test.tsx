import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { getState, setState } from '../../editor/store';
import { InspectorS2 } from './InspectorS2';

// Lightweight passthrough mock for @react-spectrum/s2 (its ESM bundle imports raw .css files under Node/jsdom)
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

const screens = [
  { kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: false },
  { kind: 'space', atFrame: 30, template: 'sharedSpace', space: 'figma-family-grocery', animate: true },
];

function makeProject() {
  const base = createEmptyProject('s2-screen-crossfade-test');
  const phone = {
    type: 'phone',
    device: { kind: 'webgl3d', finish: 'natural-titanium' },
    layout: { '9x16': { cx: 540, cy: 960, height: 1480 } },
    background: { kind: 'color', color: '#FFFFFF' },
    entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
    screenStartFrame: 0,
  };
  return parseProject({
    ...base,
    formats: ['9x16'],
    beats: [
      { ...phone, id: 'intro-phone', durationFrames: 48, screen: [screens[0]] },
      { ...phone, id: 'shop-phone', durationFrames: 120, screen: screens },
    ],
    deviceOverlays: [
      {
        id: 'shop-overlay',
        label: 'Shop overlay',
        enabled: true,
        startFrame: 10,
        durationFrames: 120,
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: { '9x16': { cx: 540, cy: 960, height: 1480 } },
        screen: screens,
        screenStartFrame: 0,
      },
    ],
  });
}

const beatScreen = (index: number) => (getState().project!.beats.find((b) => b.id === 'shop-phone') as PhoneBeat).screen[index];
const overlayScreen = (index: number) => getState().project!.deviceOverlays!.find((o) => o.id === 'shop-overlay')!.screen[index];
const dial = (host: HTMLElement, index: number) =>
  host.querySelector(`[data-testid="dial-space-crossfade-${index}"] [role="slider"]`);
const press = (el: Element, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

describe('Spectrum 2 PhoneClipS2 space Crossfade dial', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = makeProject();
    setState({
      project,
      projectKey: project.id,
      frame: 0,
      playing: false,
      format: '9x16',
      locale: 'en-US',
      selection: { beatId: 'shop-phone' },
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

  it('shows only on space states that cut in over an earlier state', () => {
    expect(host.querySelector('[data-testid="screen-0"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="space-crossfade-0"]')).toBeNull();
    const group = host.querySelector('[data-testid="space-crossfade-1"]');
    expect(group?.textContent).toContain('Crossfade');
    expect(dial(host, 1)?.getAttribute('aria-valuenow')).toBe('0');

    act(() => setState({ selection: { beatId: 'intro-phone' } }));
    expect(host.querySelector('[data-testid="screen-0"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="dial-space-crossfade-0"]')).toBeNull();
  });

  it('writes crossfadeFrames, seeks into the dissolve, and deletes the key at 0', () => {
    // Playhead at 0 sits in the intro beat → seek to beat start 48 + cut 30 + half of the 24f max.
    press(dial(host, 1)!, 'End');
    expect(beatScreen(1)).toMatchObject({ kind: 'space', crossfadeFrames: 24 });
    expect(getState().frame).toBe(48 + 30 + 12);
    expect(dial(host, 1)?.getAttribute('aria-valuenow')).toBe('1');

    // Inside the dissolve the playhead stays put; consecutive nudges share one undo step.
    act(() => setState({ frame: 48 + 33 }));
    press(dial(host, 1)!, 'PageDown');
    expect(beatScreen(1)).toMatchObject({ crossfadeFrames: 22 });
    expect(getState().frame).toBe(48 + 33);
    expect(getState().past.length).toBe(1);

    press(dial(host, 1)!, 'Home');
    expect(beatScreen(1)).not.toHaveProperty('crossfadeFrames');
    expect(getState().frame).toBe(48 + 33);
    expect(beatScreen(0)).not.toHaveProperty('crossfadeFrames');
  });

  it('edits device overlay screens relative to the overlay start', () => {
    act(() => setState({ selection: { deviceOverlayId: 'shop-overlay' }, frame: 150 }));
    expect(host.querySelector('[data-testid="space-crossfade-0"]')).toBeNull();

    press(dial(host, 1)!, 'End');
    expect(overlayScreen(1)).toMatchObject({ kind: 'space', crossfadeFrames: 24 });
    expect(getState().frame).toBe(10 + 30 + 12);
    expect(beatScreen(1)).not.toHaveProperty('crossfadeFrames');

    press(dial(host, 1)!, 'Home');
    expect(overlayScreen(1)).not.toHaveProperty('crossfadeFrames');
  });
});
