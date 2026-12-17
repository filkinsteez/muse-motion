import { act, Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type PhoneBeat } from '../../engine/schema';
import { getState, setState } from '../../editor/store';
import { addBeatPoseAtPlayhead } from '../../editor/timeline/deviceOverlayOps';
import { InspectorS2 } from './InspectorS2';

// Lightweight passthrough mock for @react-spectrum/s2 (its ESM bundle imports raw .css files under Node/jsdom)
vi.mock('@react-spectrum/s2', () => {
  const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Accordion = ({
    children,
    expandedKeys,
  }: {
    children?: ReactNode;
    expandedKeys?: Set<string | number>;
  }) => (
    <div data-expanded-keys={expandedKeys ? Array.from(expandedKeys).join(',') : ''}>{children}</div>
  );
  const AccordionItem = ({
    id,
    children,
    'data-testid': testId,
  }: {
    id: string;
    children?: ReactNode;
    'data-testid'?: string;
  }) => (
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
  const Switch = ({
    isSelected,
    onChange,
    isDisabled,
    'data-testid': testId,
    'aria-label': ariaLabel,
  }: {
    isSelected?: boolean;
    onChange?: (v: boolean) => void;
    isDisabled?: boolean;
    'data-testid'?: string;
    'aria-label'?: string;
  }) => (
    <input
      type="checkbox"
      aria-label={ariaLabel}
      data-testid={testId}
      checked={!!isSelected}
      disabled={isDisabled}
      onChange={(e) => onChange?.(e.target.checked)}
    />
  );
  const Picker = ({ children, 'data-testid': testId }: { children?: ReactNode; 'data-testid'?: string }) => (
    <div data-testid={testId}>{children}</div>
  );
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
  const SegmentedControlItem = ({ id, children, onPress }: { id?: string; children?: ReactNode; onPress?: () => void }) =>
    onPress ? (
      <button type="button" data-segment={id} onClick={onPress}>
        {children}
      </button>
    ) : (
      <>{children}</>
    );
  return {
    Accordion,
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
    Picker,
    PickerItem: pass,
    SegmentedControl,
    SegmentedControlItem,
    Switch,
    Tab: pass,
    TabList: pass,
    TabPanel: pass,
    Tabs: pass,
  };
});

function makeFramingStudioProject() {
  const base = createEmptyProject('s2-framing-test');
  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    beats: [
      {
        id: 'payoff-phone',
        label: 'Date night payoff',
        type: 'phone',
        durationFrames: 96,
        device: { kind: 'webgl3d', finish: 'natural-titanium', turn: { yawEndDeg: 8, pitchEndDeg: 5, rollEndDeg: -2 } },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: {
          '16x9': { cx: 960, cy: -10, height: 2060 },
          '9x16': { cx: 540, cy: 960, height: 1480 },
        },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 0,
        background: { kind: 'color', color: '#FFFFFF' },
      },
      {
        id: 'space-payoff',
        label: 'Space payoff',
        type: 'phone',
        durationFrames: 120,
        device: { kind: 'webgl3d', finish: 'cobalt' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 18, easing: 'easeOutQuint' },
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
        screenStartFrame: 18,
        background: { kind: 'color', color: '#FFFFFF' },
      },
    ],
  });
}

describe('Spectrum 2 PhoneClipS2 & PoseInspectorS2 macro framing bounds and PhoneBeat poses', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    const project = makeFramingStudioProject();
    setState({
      project,
      projectKey: project.id,
      frame: 20,
      playing: false,
      format: '16x9',
      locale: 'en-US',
      selection: { beatId: 'payoff-phone' },
      selectedLineIds: [],
      past: [],
      future: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderInspector = () => {
    act(() => {
      root.render(<InspectorS2 />);
    });
  };

  it('exposes extended negative/macro X, Y, and Scale bounds on PhoneTransformS2 without clamping cy: -10', () => {
    renderInspector();

    const xSlider = host.querySelector('[data-testid="dial-phone-x"] [role="slider"]');
    const ySlider = host.querySelector('[data-testid="dial-phone-y"] [role="slider"]');
    const scaleSlider = host.querySelector('[data-testid="dial-phone-scale"] [role="slider"]');

    expect(xSlider?.getAttribute('aria-valuemin')).toBe('-960');
    expect(xSlider?.getAttribute('aria-valuemax')).toBe('2880');
    expect(ySlider?.getAttribute('aria-valuemin')).toBe('-810');
    expect(ySlider?.getAttribute('aria-valuemax')).toBe('1890');
    expect(ySlider?.getAttribute('aria-valuenow')).toBe('-10');
    expect(scaleSlider?.getAttribute('aria-valuemin')).toBe('25');
    expect(scaleSlider?.getAttribute('aria-valuemax')).toBe('400');
    expect(scaleSlider?.getAttribute('aria-valuenow')).toBe(String(Math.round((2060 / 940) * 100)));

    // Nudging Y below 0 via ArrowDown works smoothly (no clamping to 0!)
    act(() => {
      ySlider!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect((getState().project!.beats[0] as PhoneBeat).layout['16x9']?.cy).toBe(-11);

    // Center & Reset buttons stay mounted
    const centerBtn = host.querySelector<HTMLButtonElement>('[data-testid="phone-framing-center"]');
    const resetBtn = host.querySelector<HTMLButtonElement>('[data-testid="phone-framing-reset"]');
    expect(centerBtn).not.toBeNull();
    expect(resetBtn).not.toBeNull();
    expect(centerBtn!.disabled).toBe(false);
    expect(resetBtn!.disabled).toBe(false);

    // Switch to 9:16 and verify 9:16 extended bounds
    act(() => {
      setState({ format: '9x16' });
    });
    const xSlider916 = host.querySelector('[data-testid="dial-phone-x"] [role="slider"]');
    const ySlider916 = host.querySelector('[data-testid="dial-phone-y"] [role="slider"]');
    expect(xSlider916?.getAttribute('aria-valuemin')).toBe('-540');
    expect(xSlider916?.getAttribute('aria-valuemax')).toBe('1620');
    expect(ySlider916?.getAttribute('aria-valuemin')).toBe('-1440');
    expect(ySlider916?.getAttribute('aria-valuemax')).toBe('3360');
  });

  it('auto-expands Motion on PhoneBeat with poses, seeks to settled frame on pose row click, and exposes macro PoseInspector bounds', () => {
    act(() => {
      setState({ frame: 100, selection: { beatId: 'space-payoff' } });
    });
    renderInspector();

    // Motion accordion auto-expanded when beat.poses.length > 0
    const accordion = host.querySelector('[data-expanded-keys]');
    expect(accordion?.getAttribute('data-expanded-keys')?.split(',')).toContain('motion');

    // Poses section, + Pose button, and pan-to-hikes row are present
    const poseRow = host.querySelector<HTMLButtonElement>('[data-testid="pose-row-pan-to-hikes"]');
    expect(poseRow).not.toBeNull();
    expect(host.querySelector('[data-testid="add-pose-btn"]')).not.toBeNull();

    // Clicking pan-to-hikes row selects pose, opens PoseInspectorS2, and seeks to beatStart (96) + 48 + 36 = 180
    act(() => {
      poseRow!.click();
    });

    expect(getState().selection).toMatchObject({ beatId: 'space-payoff', poseId: 'pan-to-hikes' });
    expect(getState().frame).toBe(96 + 48 + 36);
    expect(host.querySelector('[data-testid="pose-inspector"]')).not.toBeNull();

    // Verify PoseInspectorS2 extended macro/negative bounds & stable Center/Reset buttons
    const poseX = host.querySelector('[data-testid="dial-pose-x"] [role="slider"]');
    const poseY = host.querySelector('[data-testid="dial-pose-y"] [role="slider"]');
    const poseH = host.querySelector('[data-testid="dial-pose-height"] [role="slider"]');
    expect(poseX?.getAttribute('aria-valuemin')).toBe('-960');
    expect(poseX?.getAttribute('aria-valuemax')).toBe('2880');
    expect(poseY?.getAttribute('aria-valuemin')).toBe('-810');
    expect(poseY?.getAttribute('aria-valuemax')).toBe('1890');
    expect(poseH?.getAttribute('aria-valuemin')).toBe('260');
    expect(poseH?.getAttribute('aria-valuemax')).toBe('3200');
    expect(host.querySelector('[data-testid="pose-layout-center"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="pose-layout-reset"]')).not.toBeNull();
  });

  it('creates a seeded PhoneBeat pose via + Pose / addBeatPoseAtPlayhead and opens PoseInspectorS2', () => {
    renderInspector();

    // + Pose button is enabled on 3D PhoneBeat even when poses is initially empty
    const addPoseBtn = host.querySelector<HTMLButtonElement>('[data-testid="add-pose-btn"]');
    expect(addPoseBtn).not.toBeNull();

    act(() => {
      setState({ frame: 30, format: '16x9', selection: { beatId: 'payoff-phone' } });
      addBeatPoseAtPlayhead('payoff-phone');
    });

    const beat = getState().project!.beats[0] as PhoneBeat;
    expect(beat.poses).toHaveLength(1);
    const created = beat.poses![0]!;
    expect(created.startFrame).toBe(30);
    expect(created.durationFrames).toBe(20);
    expect(created.layout?.['16x9']).toEqual({ cx: 960, cy: -10, height: 2060 });
    expect(created.yawDeg).toBe(8);
    expect(created.pitchDeg).toBe(5);
    expect(created.rollDeg).toBe(-2);
    expect(created.depth).toBeUndefined();
    expect(getState().selection).toMatchObject({ beatId: 'payoff-phone', poseId: created.id });
    expect(getState().frame).toBe(50);

    // PoseInspectorS2 is now open and shows Pose badge (not Swap)
    expect(host.querySelector('[data-testid="pose-inspector"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="pose-inspector"] .s2-pill')?.textContent).toBe('Pose');
  });

  it('seeks to base-layout active frame when scrubbing Transform on a PhoneBeat whose playhead is past a layout pose', () => {
    // Park playhead at frame 190 (past pan-to-hikes end 96 + 48 + 36 = 180)
    act(() => {
      setState({ frame: 190, format: '16x9', selection: { beatId: 'space-payoff' } });
    });
    renderInspector();

    const ySlider = host.querySelector('[data-testid="dial-phone-y"] [role="slider"]')!;
    act(() => {
      ySlider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });

    // Base layout updated AND playhead sought cleanly to pre-pan settled frame (96 + 18 = 114)
    expect((getState().project!.beats[1] as PhoneBeat).layout['16x9']?.cy).toBe(951);
    expect(getState().frame).toBe(96 + 18);
  });

  it('offers Stop at each / Glide through once a clip has two poses and writes poseInterpolation', () => {
    act(() => {
      setState({ frame: 100, selection: { beatId: 'space-payoff' } });
    });
    renderInspector();
    expect(host.querySelector('[data-testid="pose-interpolation"]')).toBeNull();

    act(() => {
      setState({ frame: 96 + 90 });
      addBeatPoseAtPlayhead('space-payoff');
      setState({ selection: { beatId: 'space-payoff' } });
    });
    const control = host.querySelector('[data-testid="pose-interpolation"]');
    expect(control?.getAttribute('data-selected')).toBe('eased');

    act(() => host.querySelector<HTMLButtonElement>('[data-segment="smooth"]')!.click());
    expect((getState().project!.beats[1] as PhoneBeat).poseInterpolation).toBe('smooth');
    expect(host.querySelector('[data-testid="pose-interpolation"]')?.getAttribute('data-selected')).toBe('smooth');

    act(() => host.querySelector<HTMLButtonElement>('[data-segment="eased"]')!.click());
    expect('poseInterpolation' in (getState().project!.beats[1] as PhoneBeat)).toBe(false);
  });
});
