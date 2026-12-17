import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility } from '../../engine/contracts';
import type { LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { BeatContext, FrameContext } from '../../engine/FrameContext';
import type { FrameContextValue } from '../../engine/FrameContext';
import { FORMATS } from '../../engine/formats';
import type { CardBeat, FormatId, PhoneBeat, Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { CardBeatView } from '../beats/CardBeat';
import { PhoneBeatView } from '../beats/PhoneBeat';

const BACKGROUND = '#123456';

const phone: PhoneBeat = {
  id: 'phone',
  type: 'phone',
  durationFrames: 96,
  device: { kind: 'placeholder' },
  entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
  layout: { '9x16': { cx: 540, cy: 880, height: 1400 } },
  screen: [
    { kind: 'placeholder', atFrame: 0, title: 'PLACEHOLDER — approved capture needed', body: 'Family hub' },
    { kind: 'thread', atFrame: 48, conversation: 'request', template: 'conversationHistory' },
  ],
  screenStartFrame: 24,
  background: { kind: 'color', color: BACKGROUND },
  contactShadow: true,
};

const card: CardBeat = {
  id: 'card',
  type: 'card',
  durationFrames: 48,
  text: 'Get more done together, with Muse.',
  background: '#FFFFFF',
  color: '#111112',
  fadeInFrames: 12,
};

function makeProject(): Project {
  const base = createEmptyProject('phone-render-test');
  return {
    ...base,
    participants: [
      {
        id: 'you',
        kind: 'user',
        displayName: 'Maya',
        ownerLabel: 'You',
        color: { bubbleFill: '#ffffff', bubbleText: '#111112', label: '#111112' },
        sceneAnchors: {},
      },
      {
        id: 'muse-a',
        kind: 'agent',
        displayName: 'Jollybot',
        ownerLabel: 'Your Muse',
        isOwnMuse: true,
        color: { bubbleFill: '#ffffff', bubbleText: '#111112', label: '#111112' },
        sceneAnchors: {},
      },
    ],
    conversations: [
      {
        id: 'request',
        variant: 'agent-user',
        participants: ['you', 'muse-a'],
        lines: [
          { id: 'l1', speaker: 'you', text: 'Check who can cover pickup.', inFrame: 6 },
          { id: 'l2', speaker: 'muse-a', text: 'On it.', inFrame: 40 },
        ],
      },
    ],
    beats: [phone, card],
  };
}

const project = makeProject();
const timeline = buildTimeline(project);

function render(
  node: ReactNode,
  beatIndex: number,
  frame: number,
  opts: { layer?: LayerId; format?: FormatId; labels?: boolean } = {},
): string {
  const resolved = timeline.beats[beatIndex]!;
  const ctx: FrameContextValue = {
    project,
    timeline,
    frame: resolved.start + frame,
    fps: project.fps,
    format: FORMATS[opts.format ?? '9x16'],
    locale: project.defaultLocale,
    mode: 'preview',
    playing: false,
    layers: layerVisibility(opts.layer ?? 'combined'),
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabels: opts.labels ?? true,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <BeatContext.Provider value={{ resolved, frame }}>{node}</BeatContext.Provider>
    </FrameContext.Provider>,
  );
}

describe('PhoneBeatView', () => {
  it('starts translated off-screen and renders at rest with no transform', () => {
    expect(render(<PhoneBeatView beat={phone} />, 0, 0)).toContain('translate(0px, ');
    expect(render(<PhoneBeatView beat={phone} />, 0, 30)).not.toContain('translate(');
  });

  it('draws the background only in the combined layer', () => {
    expect(render(<PhoneBeatView beat={phone} />, 0, 30)).toContain(BACKGROUND);
    const phoneLayer = render(<PhoneBeatView beat={phone} />, 0, 30, { layer: 'phone' });
    expect(phoneLayer).not.toContain(BACKGROUND);
    expect(phoneLayer).toContain('PLACEHOLDER DEVICE');
  });

  it('draws nothing in the bubbles layer', () => {
    const html = render(<PhoneBeatView beat={phone} />, 0, 30, { layer: 'bubbles' });
    expect(html).not.toContain('PLACEHOLDER');
    expect(html).not.toContain(BACKGROUND);
  });

  it('hides the device tag when placeholder labels are off', () => {
    expect(render(<PhoneBeatView beat={phone} />, 0, 30, { labels: false })).not.toContain('PLACEHOLDER DEVICE');
  });

  it('shows the placeholder screen reason and body', () => {
    const html = render(<PhoneBeatView beat={phone} />, 0, 30);
    expect(html).toContain('Approved capture needed');
    expect(html).toContain('Family hub');
  });

  it('cuts to the thread screen at its atFrame', () => {
    const html = render(<PhoneBeatView beat={phone} />, 0, 60);
    expect(html).not.toContain('Approved capture needed');
  });

  it('renders every format', () => {
    for (const format of ['9x16', '16x9', '4x5'] as const) {
      expect(render(<PhoneBeatView beat={phone} />, 0, 30, { format })).toContain('PLACEHOLDER DEVICE');
    }
  });

  it('renders a coded sharedSpace screen with its placeholder reason', () => {
    const spaceBeat: PhoneBeat = {
      ...phone,
      id: 'space-phone',
      screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', animate: true, placeholderReason: 'Field Notebook stand-in' }],
    };
    const html = render(<PhoneBeatView beat={spaceBeat} />, 0, 72);
    expect(html).toContain('data-space-screen="sharedSpace"');
    expect(html).toContain('PLACEHOLDER — Field Notebook stand-in');
  });
});

describe('CardBeatView', () => {
  it('renders only in the combined layer', () => {
    expect(render(<CardBeatView beat={card} />, 1, 20, { layer: 'phone' })).toBe('');
    expect(render(<CardBeatView beat={card} />, 1, 20, { layer: 'bubbles' })).toBe('');
    expect(render(<CardBeatView beat={card} />, 1, 20)).toContain('Get more done together, with Muse.');
  });

  it('fades the text in over fadeInFrames', () => {
    expect(render(<CardBeatView beat={card} />, 1, 0)).toContain('opacity:0');
    expect(render(<CardBeatView beat={card} />, 1, 12)).toContain('opacity:1');
  });

  it('renders an optional closing video plate behind the headline on the combined layer', () => {
    const withPlateProject: Project = {
      ...project,
      assets: [
        ...project.assets,
        {
          id: 'closing-clip',
          kind: 'video',
          path: 'assets/plates/closing.mov',
          width: 1920,
          height: 1080,
          fps: 24,
          frameCount: 120,
          source: { type: 'file' },
        },
      ],
      beats: [phone, { ...card, plate: 'closing-clip', plateTrimInFrame: 24 }],
    };
    const tl = buildTimeline(withPlateProject);
    const resolved = tl.beats[1]!;
    const cardWithPlate = resolved.beat as CardBeat;
    const renderModeHtml = renderToStaticMarkup(
      <FrameContext.Provider
        value={{
          project: withPlateProject,
          timeline: tl,
          frame: resolved.start + 20,
          fps: withPlateProject.fps,
          format: FORMATS['9x16'],
          locale: withPlateProject.defaultLocale,
          mode: 'render',
          playing: false,
          layers: layerVisibility('combined'),
          assetUrl: (p) => '/' + encodeURI(p),
          frameSources: { 'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 120 } },
          showPlaceholderLabels: false,
        }}
      >
        <BeatContext.Provider value={{ resolved, frame: 20 }}>
          <CardBeatView beat={cardWithPlate} />
        </BeatContext.Provider>
      </FrameContext.Provider>,
    );
    expect(renderModeHtml).toContain('data-muse-card-plate="card"');
    // frame 20 + trimInFrame 24 = source frame 000044
    expect(renderModeHtml).toContain('/cache/frames/closing/000044.jpg');
    expect(renderModeHtml).toContain('Get more done together, with Muse.');
    expect(render(<CardBeatView beat={cardWithPlate} />, 1, 20, { layer: 'phone' })).toBe('');
  });

  it('renders compact bubble plate above the headline with spring entrance and gradient background', () => {
    const bubbleBeat: CardBeat = {
      ...card,
      headlinesByFormat: { '9x16': 'Get more done\ntogether,\nwith Muse.' },
      background: 'linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 70%, #F2F7FF 100%)',
      plate: 'closing-clip',
      plateStyle: 'bubble',
      plateCrop: { zoom: 1.38, x: 0.49, y: 0.55 },
      plateTrimInFrame: 22,
      fadeInFrames: 14,
    };
    const bubbleProject: Project = {
      ...project,
      assets: [
        ...project.assets,
        {
          id: 'closing-clip',
          kind: 'video',
          path: 'assets/plates/closing.mov',
          width: 1926,
          height: 1076,
          fps: 24,
          frameCount: 121,
          source: { type: 'file' },
        },
      ],
      beats: [phone, bubbleBeat],
    };
    const tl = buildTimeline(bubbleProject);
    const resolved = tl.beats[1]!;
    const renderBubble = (beatFrame: number) =>
      renderToStaticMarkup(
        <FrameContext.Provider
          value={{
            project: bubbleProject,
            timeline: tl,
            frame: resolved.start + beatFrame,
            fps: bubbleProject.fps,
            format: FORMATS['9x16'],
            locale: bubbleProject.defaultLocale,
            mode: 'render',
            playing: false,
            layers: layerVisibility('combined'),
            assetUrl: (p) => '/' + encodeURI(p),
            frameSources: { 'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 121 } },
            showPlaceholderLabels: false,
          }}
        >
          <BeatContext.Provider value={{ resolved, frame: beatFrame }}>
            <CardBeatView beat={bubbleBeat} />
          </BeatContext.Provider>
        </FrameContext.Provider>,
      );

    const f0 = renderBubble(0);
    expect(f0).toContain('data-muse-card-plate-style="bubble"');
    expect(f0).toContain('linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 70%, #F2F7FF 100%)');
    expect(f0).toContain('box-shadow:none');
    expect(f0).toContain('border:none');
    expect(f0).toContain('scale(0.88)');

    const f20 = renderBubble(20);
    // frame 20 + trimInFrame 22 = source frame 000042
    expect(f20).toContain('/cache/frames/closing/000042.jpg');
    expect(f20).toContain('white-space:pre-line');
    expect(f20).toContain('Get more done\ntogether,\nwith Muse.');
    expect(f20).not.toContain('scale(0.88)');
  });

  it('renders inline plate pill inside the headline using headlinesByFormat and auto-injects {{plate}} when omitted', () => {
    const inlineBeat: CardBeat = {
      ...card,
      text: 'Get more done together, with Muse.',
      headlinesByFormat: {
        '9x16': 'Get more\ndone {{plate}} together,\nwith Muse.',
        '16x9': 'Get more done {{plate}} together,\nwith Muse.',
      },
      background: 'linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 68%, #EEF5FF 100%)',
      plate: 'closing-clip',
      plateStyle: 'inline',
      plateCrop: { zoom: 1.62, x: 0.49, y: 0.48 },
      plateTrimInFrame: 22,
      fadeInFrames: 16,
    };
    const inlineProject: Project = {
      ...project,
      assets: [
        ...project.assets,
        {
          id: 'closing-clip',
          kind: 'video',
          path: 'assets/plates/closing.mov',
          width: 1926,
          height: 1076,
          fps: 24,
          frameCount: 121,
          source: { type: 'file' },
        },
      ],
      beats: [phone, inlineBeat],
    };
    const tl = buildTimeline(inlineProject);
    const resolved = tl.beats[1]!;
    const renderInline = (beat: CardBeat, formatId: FormatId, beatFrame: number) =>
      renderToStaticMarkup(
        <FrameContext.Provider
          value={{
            project: inlineProject,
            timeline: tl,
            frame: resolved.start + beatFrame,
            fps: inlineProject.fps,
            format: FORMATS[formatId],
            locale: inlineProject.defaultLocale,
            mode: 'render',
            playing: false,
            layers: layerVisibility('combined'),
            assetUrl: (p) => '/' + encodeURI(p),
            frameSources: { 'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 121 } },
            showPlaceholderLabels: false,
          }}
        >
          <BeatContext.Provider value={{ resolved, frame: beatFrame }}>
            <CardBeatView beat={beat} />
          </BeatContext.Provider>
        </FrameContext.Provider>,
      );

    // Explicit {{plate}} in 9:16 + word reveal rises smoothly without clipping (matching words) and settles cleanly
    const f0 = renderInline(inlineBeat, '9x16', 0);
    expect(f0).toContain('data-muse-card-plate-style="inline"');
    expect(f0).not.toContain('clip-path:');
    expect(f0).toMatch(/data-muse-card-plate-slot="primary"[^>]*overflow:visible/);
    expect(f0).toMatch(/data-muse-card-plate="card"[^>]*transform:translateY\([0-9.]+px\)/);
    expect(f0).not.toContain('scale(0.72)');
    expect(f0).not.toContain('{{plate}}');

    const f24 = renderInline(inlineBeat, '9x16', 24);
    expect(f24).toContain('data-muse-card-plate-style="inline"');
    expect(f24).toContain('/cache/frames/closing/000046.jpg');
    expect(f24).toContain('<br/>');
    expect(f24).not.toContain('clip-path:');
    expect(f24).not.toMatch(/data-muse-card-plate="card"[^>]*\btransform:/);

    // Fallback when {{plate}} is omitted (e.g. toggling to Inline in the Editor without editing text)
    const autoInlineBeat: CardBeat = { ...inlineBeat, headlinesByFormat: undefined };
    const autoHtml = renderInline(autoInlineBeat, '16x9', 24);
    expect(autoHtml).toContain('data-muse-card-plate-style="inline"');
    expect(autoHtml).toContain('together,');
    expect(autoHtml).toContain('with Muse.');
  });
});
