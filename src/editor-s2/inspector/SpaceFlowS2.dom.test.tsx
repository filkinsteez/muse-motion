import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLABORATOR_STEP_IDS, COLLABORATOR_STEP_LABELS } from '../../compositions/space/figmaSkiTripCollaborators/steps';
import { COLLABORATOR_STEP_DEFAULTS as D, PRESS_FRAMES } from '../../compositions/space/figmaSkiTripCollaborators/timeline';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat, type ScreenState } from '../../engine/schema';
import { getState, setState } from '../../editor/store';
import { InspectorS2 } from './InspectorS2';

// Lightweight passthrough mock for @react-spectrum/s2 (its ESM bundle imports raw .css files under Node/jsdom)
vi.mock('@react-spectrum/s2', () => {
  const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const withTestId = ({ children, 'data-testid': testId }: { children?: ReactNode; 'data-testid'?: string }) => (
    <div data-testid={testId}>{children}</div>
  );
  const AccordionItem = ({ id, children, 'data-testid': testId }: { id: string; children?: ReactNode; 'data-testid'?: string }) => (
    <div data-accordion-item={id} data-testid={testId}>
      {children}
    </div>
  );
  const ActionButton = ({
    children,
    onPress,
    isDisabled,
    'data-testid': testId,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    isDisabled?: boolean;
    'data-testid'?: string;
  }) => (
    <button type="button" disabled={isDisabled} data-testid={testId} onClick={onPress}>
      {children}
    </button>
  );
  return {
    Accordion: pass,
    AccordionItem,
    AccordionItemHeader: pass,
    AccordionItemPanel: pass,
    AccordionItemTitle: pass,
    ActionButton,
    ColorSwatch: pass,
    ColorSwatchPicker: pass,
    Menu: pass,
    MenuItem: pass,
    MenuTrigger: pass,
    Picker: withTestId,
    PickerItem: pass,
    SegmentedControl: withTestId,
    SegmentedControlItem: pass,
    Switch: pass,
    Tab: pass,
    TabList: pass,
    TabPanel: pass,
    Tabs: pass,
  };
});

function makeFlowProject() {
  const base = createEmptyProject('s2-space-flow-test');
  const phone = {
    type: 'phone',
    device: { kind: 'webgl3d', finish: 'natural-titanium' },
    layout: { '9x16': { cx: 540, cy: 960, height: 1480 } },
    background: { kind: 'color', color: '#FFFFFF' },
  };
  return parseProject({
    ...base,
    formats: ['9x16'],
    beats: [
      {
        ...phone,
        id: 'network-phone',
        durationFrames: 96,
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 0,
      },
      {
        ...phone,
        id: 'collaborate-flow',
        durationFrames: 400,
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 18, easing: 'easeOutQuint' },
        screen: [
          {
            kind: 'space',
            atFrame: 0,
            template: 'sharedSpace',
            space: 'figma-ski-trip-collaborators',
            animate: true,
            buildStart: 6,
            flow: [{ id: 'send', atFrame: 210, durationFrames: 30 }],
          },
        ],
        screenStartFrame: 18,
      },
    ],
  });
}

const spaceState = () => {
  const beat = getState().project!.beats.find((b) => b.id === 'collaborate-flow') as PhoneBeat;
  return beat.screen[0] as Extract<ScreenState, { kind: 'space' }>;
};
const dial = (host: HTMLElement, id: string) => host.querySelector(`[data-testid="dial-space-flow-0-${id}"] [role="slider"]`);
const press = (el: Element, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

describe('Spectrum 2 PhoneClipS2 space Flow dials', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = makeFlowProject();
    setState({
      project,
      projectKey: project.id,
      frame: 20,
      playing: false,
      format: '9x16',
      locale: 'en-US',
      selection: { beatId: 'collaborate-flow' },
      selectedLineIds: [],
      past: [],
      future: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderInspector = () =>
    act(() => {
      root.render(<InspectorS2 />);
    });

  it('shows one tap-frame dial per step, resolved from cues or defaults', () => {
    renderInspector();
    const section = host.querySelector('[data-testid="space-flow-0"]');
    expect(section).not.toBeNull();
    for (const id of COLLABORATOR_STEP_IDS) {
      expect(dial(host, id)).not.toBeNull();
      expect(section!.textContent).toContain(COLLABORATOR_STEP_LABELS[id]);
    }
    expect(dial(host, 'more')?.getAttribute('aria-valuenow')).toBe(String(D.more.atFrame));
    expect(dial(host, 'send')?.getAttribute('aria-valuenow')).toBe('210');
    expect(dial(host, 'done')?.getAttribute('aria-valuenow')).toBe(String(D.done.atFrame));
    expect(host.querySelector<HTMLButtonElement>('[data-testid="space-flow-reset-0"]')!.disabled).toBe(false);

    act(() => setState({ selection: { beatId: 'network-phone' } }));
    expect(host.querySelector('[data-testid="space-flow-0"]')).toBeNull();
  });

  it('writes ordered cues into state.flow, seeks to the step, and resets to defaults', () => {
    renderInspector();

    // Playhead at 20 is far from the invite tap → seek to clip start 96 + space start (18 + 6) + release + half the answer.
    const invite = D.invite.atFrame;
    press(dial(host, 'invite')!, 'ArrowUp');
    expect(spaceState().flow).toEqual([
      { id: 'invite', atFrame: invite + 1 },
      { id: 'send', atFrame: 210, durationFrames: 30 },
    ]);
    expect(getState().frame).toBe(96 + 24 + invite + 1 + PRESS_FRAMES + Math.round(D.invite.durationFrames / 2));
    expect(getState().past.length).toBeGreaterThan(0);

    // Inside the tap → settle window the playhead stays put.
    const inside = 96 + 24 + invite + 6;
    act(() => setState({ frame: inside }));
    press(dial(host, 'invite')!, 'ArrowUp');
    expect(spaceState().flow?.[0]).toEqual({ id: 'invite', atFrame: invite + 2 });
    expect(getState().frame).toBe(inside);
    expect(dial(host, 'invite')?.getAttribute('aria-valuenow')).toBe(String(invite + 2));

    press(dial(host, 'send')!, 'ArrowDown');
    expect(spaceState().flow?.[1]).toEqual({ id: 'send', atFrame: 209, durationFrames: 30 });

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="space-flow-reset-0"]')!.click());
    expect(spaceState().flow).toBeUndefined();
    expect(dial(host, 'invite')?.getAttribute('aria-valuenow')).toBe(String(invite));
    expect(host.querySelector<HTMLButtonElement>('[data-testid="space-flow-reset-0"]')!.disabled).toBe(true);
  });
});
