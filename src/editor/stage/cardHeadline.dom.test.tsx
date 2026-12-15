import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CardBeatView } from '../../compositions/beats/CardBeat';
import { createEmptyProject } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import { BeatContext, defaultAssetUrl, FrameContext } from '../../engine/FrameContext';
import { parseProject, type CardBeat } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { getState, setState, useEditor, useProject } from '../store';
import { StageOverlays } from './Overlays';

function makeCardProject() {
  const base = createEmptyProject('card-headline-test');
  return parseProject({
    ...base,
    formats: ['9x16', '16x9', '4x5'],
    beats: [
      {
        id: 'intro-connect',
        label: 'Intro',
        type: 'card',
        durationFrames: 57,
        text: 'Connect your Muse with the people close to you.',
        headlinesByFormat: {
          '9x16': 'Connect your Muse\nwith the people\nclose to you.',
          '16x9': 'Connect your Muse with\nthe people close to you.',
          '4x5': 'Connect your Muse\nwith the people\nclose to you.',
        },
        background: '#FFFFFF',
        color: '#111112',
        reveal: 'none',
      },
    ],
  });
}

function StageHarness() {
  const project = useProject();
  const frame = useEditor((s) => s.frame);
  const formatId = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const format = getFormat(formatId);
  const timeline = buildTimeline(project);
  const resolved = timeline.beats[0]!;
  const beat = resolved.beat as CardBeat;

  return (
    <div style={{ position: 'relative', width: 960, height: 540 }}>
      <FrameContext.Provider
        value={{
          project,
          timeline,
          frame,
          fps: project.fps,
          format,
          locale,
          mode: 'preview',
          playing: false,
          layers: { background: true, phone: true, bubbles: true },
          assetUrl: defaultAssetUrl,
          showPlaceholderLabels: false,
        }}
      >
        <BeatContext.Provider value={{ resolved, frame: frame - resolved.start }}>
          <CardBeatView beat={beat} />
        </BeatContext.Provider>
      </FrameContext.Provider>
      <StageOverlays scale={0.5} format={format} />
    </div>
  );
}

function setNativeTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Stage inline CardBeat headline editing with headlinesByFormat', () => {
  let host: HTMLDivElement;
  let root: Root;
  const origCssEscape = globalThis.CSS?.escape;

  beforeEach(() => {
    if (!globalThis.CSS) (globalThis as { CSS?: { escape: (s: string) => string } }).CSS = { escape: (s: string) => s };
    else if (!globalThis.CSS.escape) globalThis.CSS.escape = (s: string) => s;

    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    setState({
      project: makeCardProject(),
      projectKey: 'card-headline-test',
      format: '16x9',
      locale: 'en-US',
      frame: 24,
      selection: { beatId: 'intro-connect' },
      selectedLineIds: [],
      bubbleBoxes: [],
      past: [],
      future: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    if (origCssEscape && globalThis.CSS) globalThis.CSS.escape = origCssEscape;
  });

  it('opens with active format headline and immediately renders updated wording after inline commit', () => {
    act(() => root.render(<StageHarness />));

    const cardTextEl = () => host.querySelector('[data-muse-card-text="intro-connect"]');
    expect(cardTextEl()?.textContent).toBe('Connect your Muse with\nthe people close to you.');

    const hitTarget = host.querySelector('[data-testid="overlay-card-text"]');
    expect(hitTarget).not.toBeNull();
    act(() => {
      hitTarget!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    const editor = host.querySelector<HTMLTextAreaElement>('[data-testid="inline-text-editor"]');
    expect(editor).not.toBeNull();
    expect(editor!.value).toBe('Connect your Muse with\nthe people close to you.');

    act(() => {
      setNativeTextareaValue(editor!, 'Your Muse. Their Muse.\nConnected.');
    });
    act(() => {
      editor!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });

    expect(host.querySelector('[data-testid="inline-text-editor"]')).toBeNull();
    const updated = getState().project!.beats[0] as CardBeat;
    expect(updated.text).toBe('Your Muse. Their Muse.\nConnected.');
    expect(updated.headlinesByFormat).toBeUndefined();
    expect(cardTextEl()?.textContent).toBe('Your Muse. Their Muse.\nConnected.');
  });

  it('preserves other formats headlinesByFormat when inline edit only adjusts line breaks', () => {
    act(() => root.render(<StageHarness />));

    const hitTarget = host.querySelector('[data-testid="overlay-card-text"]');
    act(() => {
      hitTarget!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    const editor = host.querySelector<HTMLTextAreaElement>('[data-testid="inline-text-editor"]')!;
    act(() => {
      setNativeTextareaValue(editor, 'Connect your Muse\nwith the people close to you.');
    });
    act(() => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });

    const updated = getState().project!.beats[0] as CardBeat;
    expect(updated.headlinesByFormat).toEqual({
      '9x16': 'Connect your Muse\nwith the people\nclose to you.',
      '16x9': 'Connect your Muse\nwith the people close to you.',
      '4x5': 'Connect your Muse\nwith the people\nclose to you.',
    });
    expect(host.querySelector('[data-muse-card-text="intro-connect"]')?.textContent).toBe(
      'Connect your Muse\nwith the people close to you.',
    );
  });
});
