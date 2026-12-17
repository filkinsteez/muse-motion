import { act, Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { select, update } from '../../editor/actions';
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
  const Picker = ({ 'data-testid': testId }: { 'data-testid'?: string }) => <div data-testid={testId} />;
  const SegmentedControl = ({
    children,
    selectedKey,
    onSelectionChange,
    'data-testid': testId,
  }: {
    children?: ReactNode;
    selectedKey?: string;
    onSelectionChange?: (key: string) => void;
    'data-testid'?: string;
  }) => (
    <div data-testid={testId} data-selected={selectedKey}>
      {Children.map(children, (child) =>
        isValidElement<{ id?: string }>(child) && child.props.id !== undefined
          ? cloneElement(child as ReactElement<{ id?: string; onPress?: () => void }>, { onPress: () => onSelectionChange?.(child.props.id!) })
          : child,
      )}
    </div>
  );
  const SegmentedControlItem = ({ id, children, onPress }: { id?: string; children?: ReactNode; onPress?: () => void }) => (
    <button type="button" data-segment={id} onClick={onPress}>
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
    Picker,
    PickerItem: pass,
    SegmentedControl,
    SegmentedControlItem,
    Switch: pass,
    Tab: pass,
    TabList: pass,
    TabPanel: pass,
    Tabs: pass,
  };
});

function phone(id: string, patch: Record<string, unknown>) {
  return {
    id,
    label: id,
    type: 'phone',
    durationFrames: 120,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
    layout: { '16x9': { cx: 960, cy: 540, height: 1600 } },
    ...patch,
  };
}

function makeProject() {
  return parseProject({
    ...createEmptyProject('timeline-timing-test'),
    formats: ['16x9'],
    beats: [
      phone('phone', {
        punchIn: { startFrame: 40, durationFrames: 18, scale: 1.4, mode: 'zoom' },
        poses: [
          { id: 'bar-pose', startFrame: 48, durationFrames: 36, easing: 'easeInOutCubic', yawDeg: 12 },
          { id: 'cut-pose', startFrame: 96, durationFrames: 0, easing: 'easeInOutCubic', yawDeg: -8 },
        ],
      }),
      phone('match-phone', { punchIn: { startFrame: 30, durationFrames: 0, scale: 1.6, mode: 'match', rampFrames: 6, easeFrames: 10 } }),
      phone('zero-in', { entrance: { direction: 'bottom', startFrame: 0, durationFrames: 0, easing: 'easeOutQuint' } }),
      phone('split-half', { entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'easeOutQuint' } }),
    ],
  });
}

describe('Start / Duration live on the timeline: the inspectors keep only what the timeline cannot set', () => {
  let host: HTMLDivElement;
  let root: Root;

  const show = (selection: Selection) => {
    const project = makeProject();
    setState({
      project,
      projectKey: project.id,
      frame: 0,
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
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const q = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  const beat = (id: string) => getState().project!.beats.find((b): b is PhoneBeat => b.id === id)!;

  it('can recreate lens warp zooms to the nearest hundredth on both clip edges', () => {
    show({ beatId: 'phone' });
    act(() => {
      update((project) => {
        const clip = project.beats[0]!;
        clip.inTransition = { kind: 'lens-warp', direction: 'out', durationFrames: 6, zoom: 1.33 };
        clip.outTransition = { kind: 'lens-warp', direction: 'out', durationFrames: 7, zoom: 1.46 };
      });
    });
    for (const phase of ['in', 'out']) {
      const slider = q(`dial-transition-${phase}-zoom`)!.querySelector('[role="slider"]')!;
      act(() => {
        slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
    }
    expect(beat('phone').inTransition?.zoom).toBe(1.34);
    expect(beat('phone').outTransition?.zoom).toBe(1.47);
  });

  it('the In inspector has no Start / Duration for an entrance with a pill, and keeps direction, easing and 3D', () => {
    show({ beatId: 'phone', entrance: true });
    expect(q('entrance-inspector')).not.toBeNull();
    expect(q('entrance-timing-dials')).toBeNull();
    expect(q('dial-entrance-start')).toBeNull();
    expect(q('dial-entrance-duration')).toBeNull();
    expect(q('entrance-direction')).not.toBeNull();
    expect(q('entrance-easing')).not.toBeNull();
    expect(q('dial-entrance-yaw')).not.toBeNull();
    expect(q('dial-entrance-start-yaw')).not.toBeNull();
    expect(q('dial-entrance-screen-start')).not.toBeNull();
  });

  it('an entrance with no pill keeps Start / Duration, steady while it is edited into one, until reselected', () => {
    show({ beatId: 'zero-in', entrance: true });
    expect(q('dial-entrance-start')).not.toBeNull();
    expect(q('dial-entrance-duration')).not.toBeNull();

    act(() => {
      update((d) => {
        const b = d.beats.find((x): x is PhoneBeat => x.id === 'zero-in')!;
        b.entrance = { ...b.entrance, durationFrames: 12 };
      });
    });
    expect(q('dial-entrance-duration')).not.toBeNull();

    act(() => select({ beatId: 'phone', entrance: true }));
    expect(q('dial-entrance-duration')).toBeNull();
    act(() => select({ beatId: 'zero-in', entrance: true }));
    expect(q('entrance-inspector')).not.toBeNull();
    expect(q('dial-entrance-duration')).toBeNull();
  });

  it('picking a direction for an entrance with no length gives it the default one, so its pill appears', () => {
    show({ beatId: 'split-half', entrance: true });
    act(() => q('entrance-direction')!.querySelector<HTMLButtonElement>('[data-segment="bottom"]')!.click());
    expect(beat('split-half').entrance).toMatchObject({ direction: 'bottom', startFrame: 0, durationFrames: 20 });
    expect(q('entrance-timing-dials')).toBeNull();
    expect(q('entrance-easing')).not.toBeNull();
  });

  it('Pose / Swap timing keeps At playhead and easing; only a cut pose keeps Duration', () => {
    show({ beatId: 'phone', poseId: 'bar-pose' });
    expect(q('pose-inspector')).not.toBeNull();
    expect(q('pose-timing-dials')).toBeNull();
    expect(q('dial-pose-start')).toBeNull();
    expect(q('dial-pose-duration')).toBeNull();
    expect(q('pose-at-playhead')).not.toBeNull();
    expect(q('pose-easing')).not.toBeNull();
    expect(q('dial-pose-yaw')).not.toBeNull();

    act(() => select({ beatId: 'phone', poseId: 'cut-pose' }));
    expect(q('dial-pose-start')).toBeNull();
    expect(q('dial-pose-duration')).not.toBeNull();
  });

  it('the punch-in inspector has no Start / Duration in any style; Match keeps Ramp and Ease', () => {
    show({ beatId: 'phone', punchIn: true });
    expect(q('punch-in-inspector')).not.toBeNull();
    expect(q('punch-in-mode')?.getAttribute('data-selected')).toBe('zoom');
    expect(q('punch-in-timing-dials')).toBeNull();
    expect(q('dial-punch-start')).toBeNull();
    expect(q('dial-punch-duration')).toBeNull();
    expect(q('dial-punch-zoom')).not.toBeNull();

    act(() => q('punch-in-mode')!.querySelector<HTMLButtonElement>('[data-segment="cut"]')!.click());
    expect(q('punch-in-timing-dials')).toBeNull();

    act(() => select({ beatId: 'match-phone', punchIn: true }));
    expect(q('dial-punch-start')).toBeNull();
    expect(q('dial-punch-ramp')).not.toBeNull();
    expect(q('dial-punch-ease')).not.toBeNull();
  });

  it('Phone clip → Entrance and → Punch in drop Start / Duration and keep everything else', () => {
    show({ beatId: 'phone' });
    expect(q('phone-entrance-timing-dials')).toBeNull();
    expect(q('entrance-easing')).not.toBeNull();
    const punch = q('punch-in')!;
    expect(punch).not.toBeNull();
    expect(punch.textContent).not.toMatch(/Start|Duration/);
    expect(punch.textContent).toContain('Focus X');

    act(() => select({ beatId: 'zero-in' }));
    expect(q('phone-entrance-timing-dials')).not.toBeNull();
  });
});
