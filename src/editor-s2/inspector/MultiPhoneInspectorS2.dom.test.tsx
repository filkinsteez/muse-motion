import { act, Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject } from '../../engine/schema';
import { undo } from '../../editor/actions';
import { getState, setState } from '../../editor/store';
import { InspectorS2 } from './InspectorS2';

// Lightweight passthrough mock for @react-spectrum/s2 (its ESM bundle imports raw .css files under Node/jsdom)
vi.mock('@react-spectrum/s2', () => {
  const pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const ActionButton = ({ children, onPress, 'data-testid': testId }: { children?: ReactNode; onPress?: () => void; 'data-testid'?: string }) => (
    <button type="button" data-testid={testId} onClick={onPress}>
      {children}
    </button>
  );
  const Picker = ({ children, selectedKey, 'data-testid': testId }: { children?: ReactNode; selectedKey?: string | null; 'data-testid'?: string }) => (
    <div data-testid={testId} data-selected={selectedKey ?? 'none'}>
      {children}
    </div>
  );
  const ColorSwatchPicker = ({ children, value }: { children?: ReactNode; value?: string }) => (
    <div data-testid="finish-picker" data-value={value}>
      {children}
    </div>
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
    ColorSwatchPicker,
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

function phone(id: string, startFrame: number, finish: string, entrance: { direction: string; durationFrames: number }) {
  return {
    id,
    label: `Phone ${id.toUpperCase()}`,
    enabled: true,
    startFrame,
    durationFrames: 120,
    device: { kind: 'webgl3d', finish },
    entrance: { startFrame: 0, easing: 'easeOutQuint', ...entrance },
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
    screen: [{ kind: 'thread', atFrame: 0, conversation: 'chat', template: 'museChat' }],
    screenStartFrame: 24,
  };
}

function makeProject() {
  return parseProject({
    ...createEmptyProject('multi-phone-inspector-test'),
    formats: ['16x9'],
    participants: [
      { id: 'sara', kind: 'user', displayName: 'Sara', ownerLabel: 'You', color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' }, sceneAnchors: {} },
    ],
    conversations: [{ id: 'chat', variant: 'agent-user', participants: ['sara'], lines: [{ id: 'l1', speaker: 'sara', text: 'Hi', inFrame: 0 }] }],
    beats: [{ id: 'end-card', type: 'card', durationFrames: 312, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [
      phone('a', 40, 'cobalt', { direction: 'bottom', durationFrames: 24 }),
      phone('b', 60, 'terracotta', { direction: 'bottom', durationFrames: 24 }),
      phone('c', 80, 'cobalt', { direction: 'left', durationFrames: 30 }),
    ],
  });
}

describe('MultiPhoneInspectorS2: N phones selected, mixed values, one-step group edits', () => {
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

  const q = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

  it('shows a clear header and only the controls that make sense for several phones', () => {
    expect(q('multi-phone-inspector')).not.toBeNull();
    expect(q('multi-phone-count')?.textContent).toBe('3 phones selected');
    expect(q('multi-phone-list')?.querySelectorAll('[data-testid^="multi-phone-item-"]')).toHaveLength(3);

    // single-phone-only UI stays out: name/duration header, Script tab, screens, layout, poses
    expect(q('device-overlay-header')).toBeNull();
    expect(q('tab-script')).toBeNull();
    expect(q('add-screen')).toBeNull();
    expect(q('phone-transform-dials')).toBeNull();
    // the group's start is set by dragging it on the timeline, not in the inspector
    expect(q('dial-multi-phone-start')).toBeNull();
    expect(q('multi-phone-start-at-playhead')).toBeNull();
    expect(q('dial-multi-phone-retime')).not.toBeNull();
  });

  it('marks values that differ as mixed and shared values as set', () => {
    expect(q('multi-phone-finish-label')?.textContent).toBe('Mixed');
    expect(q('finish-picker')?.getAttribute('data-value')).toBe('#00000000');
    expect(q('multi-phone-entrance-direction')?.getAttribute('data-selected')).toBe('__mixed__');
    expect(q('dial-multi-phone-entrance-duration')?.hasAttribute('data-mixed')).toBe(true);
    expect(q('dial-multi-phone-entrance-start')?.hasAttribute('data-mixed')).toBe(false);
    expect(q('multi-phone-entrance-easing')?.getAttribute('data-selected')).toBe('easeOutQuint');
    expect(q('multi-phone-span')?.textContent).toContain('f40–f200');
  });

  it('applies an entrance edit to every selected phone as one undo step and seeks into the entrance', () => {
    const top = q('multi-phone-entrance-direction')?.querySelector<HTMLButtonElement>('[data-segment="top"]');
    act(() => top!.click());

    expect(getState().project!.deviceOverlays!.map((o) => o.entrance.direction)).toEqual(['top', 'top', 'top']);
    expect(q('multi-phone-entrance-direction')?.getAttribute('data-selected')).toBe('top');
    expect(getState().past).toHaveLength(1);
    // the playhead was before phone A (the primary); it now sits inside A's entrance so the edit is visible
    expect(getState().frame).toBeGreaterThanOrEqual(40);
    expect(getState().frame).toBeLessThanOrEqual(64);

    act(() => undo());
    expect(getState().project!.deviceOverlays!.map((o) => o.entrance.direction)).toEqual(['bottom', 'bottom', 'left']);
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'b', 'c']);
  });

  it('a list row narrows the selection to that phone; its remove button drops it from the group', () => {
    act(() => q('multi-phone-remove-b')!.click());
    expect(getState().selection.deviceOverlayIds).toEqual(['a', 'c']);
    expect(q('multi-phone-count')?.textContent).toBe('2 phones selected');

    act(() => q('multi-phone-item-c')!.querySelector('button')!.click());
    expect(getState().selection).toEqual({ deviceOverlayId: 'c' });
    expect(q('multi-phone-inspector')).toBeNull();
    expect(q('device-overlay-header')).not.toBeNull();
  });
});
