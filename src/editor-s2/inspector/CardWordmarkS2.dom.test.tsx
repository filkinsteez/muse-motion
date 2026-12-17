import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type CardBeat } from '../../engine/schema';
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

function makeWordmarkProject() {
  const base = createEmptyProject('s2-wordmark-test');
  const card = {
    type: 'card',
    durationFrames: 64,
    background: '#FFFFFF',
    color: '#111112',
    reveal: 'staccato',
    fadeInFrames: 14,
  };
  return parseProject({
    ...base,
    formats: ['16x9', '9x16'],
    assets: [{ id: 'brand-muse-wordmark', kind: 'image', path: 'assets/brand/muse-wordmark.svg', width: 213.729, height: 76 }],
    beats: [
      {
        ...card,
        id: 'intro-title',
        text: 'Introducing\n{{wordmark}} shared spaces',
        wordmark: { asset: 'brand-muse-wordmark', capTop: 0, baseline: 0.985 },
        fadeOut: { startFrame: 54, durationFrames: 10 },
      },
      { ...card, id: 'token-only', text: 'Meet {{wordmark}} today' },
      { ...card, id: 'plain', text: 'Create, plan, and collaborate together' },
    ],
  });
}

const card = (id: string) => getState().project!.beats.find((b) => b.id === id) as CardBeat;
const slider = (host: HTMLElement, testId: string) => host.querySelector(`[data-testid="${testId}"] [role="slider"]`);
const press = (el: Element, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

describe('Spectrum 2 CardClipS2 Wordmark section', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const project = makeWordmarkProject();
    setState({
      project,
      projectKey: project.id,
      frame: 0,
      playing: false,
      format: '16x9',
      locale: 'en-US',
      selection: { beatId: 'intro-title' },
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

  it('scrubs wordmark size and vertical offset through undo history and seeks into the settled hold', () => {
    renderInspector();
    expect(host.querySelector('[data-testid="card-wordmark-section"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="card-wordmark-slot"]')).not.toBeNull();

    const size = slider(host, 'dial-card-wordmark-size')!;
    expect(size.getAttribute('aria-valuenow')).toBe('100');
    expect(size.getAttribute('aria-valuemin')).toBe('50');
    expect(size.getAttribute('aria-valuemax')).toBe('200');
    expect(host.querySelector<HTMLButtonElement>('[data-testid="card-wordmark-reset"]')!.disabled).toBe(true);

    // Playhead at frame 0 is mid-reveal → scrubbing parks it on the first fully revealed frame (fadeInFrames 14).
    press(size, 'ArrowUp');
    expect(card('intro-title').wordmark).toMatchObject({ asset: 'brand-muse-wordmark', baseline: 0.985, scale: 1.01 });
    expect(getState().frame).toBe(14);
    expect(getState().past.length).toBeGreaterThan(0);

    const offset = slider(host, 'dial-card-wordmark-offset')!;
    expect(offset.getAttribute('aria-valuenow')).toBe('0');
    press(offset, 'ArrowDown');
    expect(card('intro-title').wordmark?.offsetY).toBe(-0.005);

    // Inside the hold the playhead stays put; past the fadeOut start (54) it seeks back.
    act(() => setState({ frame: 30 }));
    press(size, 'ArrowUp');
    expect(getState().frame).toBe(30);
    act(() => setState({ frame: 60 }));
    press(size, 'ArrowUp');
    expect(getState().frame).toBe(14);

    act(() => host.querySelector<HTMLButtonElement>('[data-testid="card-wordmark-reset"]')!.click());
    expect(card('intro-title').wordmark).toEqual({ asset: 'brand-muse-wordmark', capTop: 0, baseline: 0.985 });
  });

  it('shows only the image slot on a token-only card and hides the section on cards without the token', () => {
    act(() => setState({ selection: { beatId: 'token-only' } }));
    renderInspector();
    expect(host.querySelector('[data-testid="card-wordmark-slot"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="card-wordmark-dials"]')).toBeNull();

    act(() => setState({ selection: { beatId: 'plain' } }));
    expect(host.querySelector('[data-testid="card-wordmark-section"]')).toBeNull();
  });
});
