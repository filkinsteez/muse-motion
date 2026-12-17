import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FORMATS } from '../../engine/formats';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, type CardBeat, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { Sequence } from '../Sequence';

function makeCompositeEndCardProject(cardOverrides: Partial<CardBeat> = {}): Project {
  const base = createEmptyProject('composite-end-card');
  const card: CardBeat = {
    id: 'end-card',
    type: 'card',
    durationFrames: 144,
    text: 'Bring your people {{plate}} and plans together, with Muse Network.',
    headlinesByFormat: {
      '16x9': 'Bring your people {{plate}} and plans\ntogether, with Muse Network.',
    },
    background: '#FFFFFF',
    color: '#111112',
    fadeInFrames: 16,
    fontScale: 0.86,
    fontScales: { '16x9': 0.84 },
    reveal: 'words',
    plate: 'closing-clip',
    plateStyle: 'inline',
    plateCrop: { zoom: 1.48, x: 0.5, y: 0.535 },
    plateSize: 1.08,
    plateTrimInFrame: 12,
    positions: { '16x9': { x: 960, y: 540 } },
    phone: {
      device: {
        kind: 'webgl3d',
        finish: 'natural-titanium',
        turn: {
          yawStartDeg: 0,
          yawEndDeg: 0,
          pitchStartDeg: 18,
          pitchEndDeg: 4,
          rollStartDeg: 0,
          rollEndDeg: 0,
          holdFloatDeg: 1.0,
        },
      },
      entrance: { direction: 'bottom', startFrame: 44, durationFrames: 24, easing: 'easeOutQuint' },
      layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
      screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
      screenStartFrame: 68,
      contactShadow: false,
    },
    ...cardOverrides,
  };

  return parseProject({
    ...base,
    formats: ['16x9'],
    participants: [
      {
        id: 'muse-a',
        kind: 'agent',
        displayName: "Sara's Muse",
        ownerLabel: "Sara's Muse",
        isOwnMuse: true,
        avatar: 'avatar-own',
        color: { bubbleFill: '#DCEBFF', bubbleText: '#0F1E33', label: '#1E4B8F' },
        sceneAnchors: {},
      },
    ],
    assets: [
      {
        id: 'closing-clip',
        kind: 'video',
        path: 'assets/plates/closing.mov',
        width: 1920,
        height: 1080,
        fps: 24,
        frameCount: 120,
        source: { type: 'generated' },
      },
      {
        id: 'avatar-own',
        kind: 'avatar',
        path: 'assets/avatars/date-night-left.png',
        width: 512,
        height: 512,
        source: { type: 'generated' },
      },
    ],
    beats: [card],
  });
}

function renderSequence(
  project: Project,
  frame: number,
  opts: { layer?: LayerId; format?: FormatId } = {},
): string {
  const timeline = buildTimeline(project);
  const ctx: FrameContextValue = {
    project,
    timeline,
    frame,
    fps: project.fps,
    format: FORMATS[opts.format ?? '16x9'],
    locale: project.defaultLocale,
    mode: 'render',
    playing: false,
    layers: layerVisibility(opts.layer ?? 'combined'),
    assetUrl: (path) => '/' + encodeURI(path),
    frameSources: { 'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 120 } },
    showPlaceholderLabels: false,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <Sequence />
    </FrameContext.Provider>,
  );
}

describe('Composite CardBeat (headline + inline pill + rising 3D Muse Network phone)', () => {
  it('renders headline, inline video pill, and Phone3D running MuseNetworkSpace together on combined layer', () => {
    const project = makeCompositeEndCardProject();
    const html = renderSequence(project, 60, { layer: 'combined', format: '16x9' });

    expect(html).toContain('data-muse-card-text="end-card"');
    expect(html).toContain('data-muse-card-plate-style="inline"');
    expect(html).toContain('/cache/frames/closing/000072.jpg');
    expect(html).toContain('data-muse-card-phone="end-card"');
    expect(html).toContain('data-device-kind="webgl3d"');
    expect(html).toContain('data-device-finish="natural-titanium"');
    expect(html).toContain('data-space-screen="muse-network"');
    expect(html).toContain('Muse Network');
    expect(html).toContain('EARLY ACCESS');
    expect(html).toContain('/assets/avatars/date-night-left.png');
  });

  it('isolates the rising phone cleanly on the phone layer and emits nothing on bubbles', () => {
    const project = makeCompositeEndCardProject();

    const phoneOnly = renderSequence(project, 60, { layer: 'phone', format: '16x9' });
    expect(phoneOnly).toContain('data-muse-card-phone="end-card"');
    expect(phoneOnly).toContain('data-device-kind="webgl3d"');
    expect(phoneOnly).toContain('data-space-screen="muse-network"');
    expect(phoneOnly).not.toContain('data-muse-card-text="end-card"');
    expect(phoneOnly).not.toContain('data-muse-card-plate-style="inline"');
    expect(phoneOnly).not.toContain('background:#FFFFFF');

    const bubblesOnly = renderSequence(project, 60, { layer: 'bubbles', format: '16x9' });
    expect(bubblesOnly).not.toContain('data-muse-card-phone');
    expect(bubblesOnly).not.toContain('data-muse-card-text');
  });

  it('keeps plain CardBeats (without phone) empty on the phone layer', () => {
    const plain = makeCompositeEndCardProject({ phone: undefined });
    const phoneOnly = renderSequence(plain, 40, { layer: 'phone', format: '16x9' });
    expect(phoneOnly).not.toContain('data-muse-card-text');
    expect(phoneOnly).not.toContain('data-muse-card-phone');
  });

  it('centers the headline on the frame automatically when positions is omitted and stacks Phone3D above card text', () => {
    const noPos = makeCompositeEndCardProject({ positions: undefined });
    const html = renderSequence(noPos, 80, { layer: 'combined', format: '16x9' });
    // Default centered boxY = 540, halfSpanY = 486 in 16x9 (safe top/bottom = 54) -> top = 540 - 486 = 54px
    expect(html).toContain('data-muse-card-content="end-card"');
    expect(html).toContain('top:54px');
    expect(html).toMatch(/data-muse-card-content="end-card"[^>]*z-index:1/);
    expect(html).toMatch(/data-muse-card-phone="end-card"[^>]*z-index:2/);
    expect(html.indexOf('data-muse-card-content="end-card"')).toBeLessThan(html.indexOf('data-muse-card-phone="end-card"'));
  });

  it('animates a 2D placeholder device overlay from off-screen bottom to settled rest', () => {
    const with2d = makeCompositeEndCardProject({
      phone: {
        device: { kind: 'placeholder' },
        entrance: { direction: 'bottom', startFrame: 44, durationFrames: 24, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1060, height: 1620 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 68,
      },
    });

    expect(renderSequence(with2d, 44, { layer: 'phone', format: '16x9' })).toContain('translate(0px, ');
    expect(renderSequence(with2d, 72, { layer: 'phone', format: '16x9' })).not.toContain('translate(0px, ');
  });
});

describe('Independent DeviceOverlay track in Sequence', () => {
  it('keeps only matching phones inside the lens-warp card through the settled hold', () => {
    const base = makeCompositeEndCardProject({
      phone: undefined,
      inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 12, zoom: 1.4, warp: 0.6 },
    });
    const phone = {
      device: { kind: 'placeholder' },
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: 540, height: 900 } },
      screen: [{ kind: 'placeholder', atFrame: 0, title: 'Demo', body: 'Demo' }],
      screenStartFrame: 0,
    };
    const project = parseProject({
      ...base,
      deviceOverlays: [
        { ...phone, id: 'aligned', startFrame: 0, durationFrames: 144 },
        { ...phone, id: 'late', startFrame: 1, durationFrames: 143 },
        { ...phone, id: 'long', startFrame: 0, durationFrames: 145 },
      ],
    });
    for (const frame of [2, 60]) {
      const doc = new DOMParser().parseFromString(renderSequence(project, frame), 'text/html');
      const card = doc.querySelector('[data-beat-id="end-card"]')!;
      expect(doc.querySelectorAll('[data-device-overlay]')).toHaveLength(3);
      expect(card.querySelectorAll('[data-device-overlay]')).toHaveLength(1);
      expect(card.querySelector('[data-device-overlay="aligned"]')).not.toBeNull();
      if (frame === 2) expect(card.querySelector('[data-muse-transition] [data-device-overlay="aligned"]')).not.toBeNull();
    }
  });

  it('renders DeviceOverlay above a plain CardBeat during its span, hides it before startFrame, and isolates phone layer', () => {
    const base = makeCompositeEndCardProject({ phone: undefined });
    const withTrack = parseProject({
      ...base,
      deviceOverlays: [
        {
          id: 'muse-network-phone',
          label: 'Muse Network UI (phone)',
          enabled: true,
          startFrame: 44,
          durationFrames: 100,
          device: { kind: 'webgl3d', finish: 'natural-titanium' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
          layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
          screenStartFrame: 24,
          contactShadow: false,
        },
      ],
    });

    // Before startFrame (f30): centered card only, zero device overlay
    const before = renderSequence(withTrack, 30, { layer: 'combined', format: '16x9' });
    expect(before).toContain('data-muse-card-text="end-card"');
    expect(before).not.toContain('data-device-overlay');

    // During overlay span (f80): both card and device overlay render with overlay at z-index:20
    const during = renderSequence(withTrack, 80, { layer: 'combined', format: '16x9' });
    expect(during).toContain('data-muse-card-text="end-card"');
    expect(during).toContain('data-device-overlay="muse-network-phone"');
    expect(during).toMatch(/data-device-overlay="muse-network-phone"[^>]*z-index:20/);
    expect(during).toContain('data-space-screen="muse-network"');
    expect(during.indexOf('data-muse-card-text="end-card"')).toBeLessThan(during.indexOf('data-device-overlay="muse-network-phone"'));

    // Phone layer isolates ONLY the DeviceOverlay; bubbles layer emits nothing
    const phoneOnly = renderSequence(withTrack, 80, { layer: 'phone', format: '16x9' });
    expect(phoneOnly).toContain('data-device-overlay="muse-network-phone"');
    expect(phoneOnly).not.toContain('data-muse-card-text="end-card"');
    const bubblesOnly = renderSequence(withTrack, 80, { layer: 'bubbles', format: '16x9' });
    expect(bubblesOnly).not.toContain('data-device-overlay');
  });

  it('continues rendering an active DeviceOverlay even if it extends past the last beat', () => {
    const base = makeCompositeEndCardProject({ durationFrames: 60, phone: undefined });
    const extended = parseProject({
      ...base,
      deviceOverlays: [
        {
          id: 'tail-phone',
          enabled: true,
          startFrame: 40,
          durationFrames: 50,
          device: { kind: 'placeholder' },
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          layout: { '16x9': { cx: 960, cy: 540, height: 900 } },
          screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: false }],
          screenStartFrame: 0,
        },
      ],
    });
    const tailHtml = renderSequence(extended, 75, { layer: 'combined', format: '16x9' });
    expect(tailHtml).not.toContain('data-beat-id="end-card"');
    expect(tailHtml).toContain('data-device-overlay="tail-phone"');
  });
});

describe('Intro Connection CardBeat (2D Person-to-Muse lockup)', () => {
  it('renders both person+Muse pods, avatars, labels, and connection bridge cleanly on background/combined layers', () => {
    const base = createEmptyProject('intro-connect-test');
    const project = parseProject({
      ...base,
      formats: ['16x9', '9x16'],
      assets: [
        { id: 'person-a', kind: 'avatar', path: 'assets/avatars/pickup-person-maya.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'muse-a', kind: 'avatar', path: 'assets/avatars/plush-cap.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'person-b', kind: 'avatar', path: 'assets/avatars/pickup-person-dan.png', width: 512, height: 512, source: { type: 'generated' } },
        { id: 'muse-b', kind: 'avatar', path: 'assets/avatars/plush-sunglasses.png', width: 512, height: 512, source: { type: 'generated' } },
      ],
      beats: [
        {
          id: 'intro-connect',
          type: 'card',
          durationFrames: 66,
          text: 'Connect your Muse with the people close to you.',
          background: '#FFFFFF',
          color: '#111112',
          fadeInFrames: 18,
          fontScale: 0.88,
          fontScales: { '16x9': 0.82 },
          reveal: 'words',
          connection: {
            left: {
              personAvatar: 'person-a',
              museAvatar: 'muse-a',
              personName: 'You',
              museLabel: 'Your Muse',
              accentColor: '#1E4B8F',
            },
            right: {
              personAvatar: 'person-b',
              museAvatar: 'muse-b',
              personName: 'Dan',
              museLabel: "Dan's Muse",
              accentColor: '#8C4A0E',
            },
            connectFrame: 14,
          },
        },
      ],
    });

    const settled = renderSequence(project, 40, { layer: 'combined', format: '16x9' });
    expect(settled).toContain('data-muse-card-connection="intro-connect"');
    expect(settled).toContain('data-muse-connection-pod="left"');
    expect(settled).toContain('data-muse-connection-pod="right"');
    expect(settled).toContain('data-muse-connection-bridge');
    expect(settled).toContain('data-muse-connection-node');
    expect(settled).toContain('/assets/avatars/pickup-person-maya.png');
    expect(settled).toContain('/assets/avatars/plush-cap.png');
    expect(settled).toContain('/assets/avatars/pickup-person-dan.png');
    expect(settled).toContain('/assets/avatars/plush-sunglasses.png');
    expect(settled).toContain('Your Muse');
    expect(settled).toContain('Dan&#x27;s Muse');

    const phoneOnly = renderSequence(project, 40, { layer: 'phone', format: '16x9' });
    expect(phoneOnly).not.toContain('data-muse-card-connection');
  });
});

describe('CardPlatePill visual treatments & aspect shapes', () => {
  it('renders all 4 plateTreatment styles (borderless, soft, framed, card) with exact attributes and CSS', () => {
    const cases = [
      {
        treatment: 'borderless' as const,
        expected: ['data-muse-card-plate-treatment="borderless"', 'border-radius:9999px', 'border:none', 'box-shadow:none'],
      },
      {
        treatment: 'soft' as const,
        expected: [
          'data-muse-card-plate-treatment="soft"',
          'border-radius:9999px',
          'border:1px solid rgba(17, 17, 18, 0.06)',
          'box-shadow:0 8px 24px rgba(17, 17, 18, 0.10)',
        ],
      },
      {
        treatment: 'framed' as const,
        expected: [
          'data-muse-card-plate-treatment="framed"',
          'border-radius:9999px',
          'border:2px solid rgba(17, 17, 18, 0.14)',
          'box-shadow:0 4px 14px rgba(17, 17, 18, 0.06)',
        ],
      },
      {
        treatment: 'card' as const,
        // 16x9 fontSize = Math.round(88 * 0.84 * Math.sqrt(1920/1080)) = 99; inlinePillH = Math.round(99 * 1.18 * 1.08) = 126; radius = Math.round(126 * 0.24) = 30
        expected: [
          'data-muse-card-plate-treatment="card"',
          'border-radius:30px',
          'border:1px solid rgba(17, 17, 18, 0.08)',
          'box-shadow:0 10px 26px rgba(17, 17, 18, 0.10)',
        ],
      },
    ];

    for (const { treatment, expected } of cases) {
      const project = makeCompositeEndCardProject({ phone: undefined, plateTreatment: treatment });
      const html = renderSequence(project, 40, { layer: 'combined', format: '16x9' });
      for (const fragment of expected) {
        expect(html).toContain(fragment);
      }
    }

    // Default when plateTreatment is omitted stays borderless
    const defaultHtml = renderSequence(makeCompositeEndCardProject({ phone: undefined }), 40, { layer: 'combined', format: '16x9' });
    expect(defaultHtml).toContain('data-muse-card-plate-treatment="borderless"');
    expect(defaultHtml).toContain('data-muse-card-plate-aspect="pill"');
  });

  it('renders all 3 plateAspect shapes (pill, wide, square) for both inline and bubble styles', () => {
    // Inline in 16x9: height = 126px -> pill: round(126*1.48)=186, wide: round(126*1.85)=233, square: round(126*1.08)=136
    const inlineCases = [
      { aspect: 'pill' as const, width: 186, height: 126 },
      { aspect: 'wide' as const, width: 233, height: 126 },
      { aspect: 'square' as const, width: 136, height: 126 },
    ];
    for (const { aspect, width, height } of inlineCases) {
      const project = makeCompositeEndCardProject({ phone: undefined, plateStyle: 'inline', plateAspect: aspect });
      const html = renderSequence(project, 40, { layer: 'combined', format: '16x9' });
      expect(html).toContain(`data-muse-card-plate-aspect="${aspect}"`);
      expect(html).toContain(`width:${width}px;height:${height}px`);
    }

    // Bubble in 16x9 with plateSize 1: height = 178px -> pill: round(178*(286/208))=245, wide: round(178*1.75)=312, square: round(178*1.05)=187
    const bubbleCases = [
      { aspect: 'pill' as const, width: 245, height: 178 },
      { aspect: 'wide' as const, width: 312, height: 178 },
      { aspect: 'square' as const, width: 187, height: 178 },
    ];
    for (const { aspect, width, height } of bubbleCases) {
      const project = makeCompositeEndCardProject({ phone: undefined, plateStyle: 'bubble', plateSize: 1, plateAspect: aspect });
      const html = renderSequence(project, 40, { layer: 'combined', format: '16x9' });
      expect(html).toContain('data-muse-card-plate-style="bubble"');
      expect(html).toContain(`data-muse-card-plate-aspect="${aspect}"`);
      expect(html).toContain(`width:${width}px;height:${height}px`);
    }
  });

  it('reveals words and inline plate pills with unclipped floating Y-rise + smooth opacity fade (zero clip-path / overflow:hidden mask) and settles cleanly', () => {
    // 1. Plain multi-word headline (e.g. Beat 1 "Introducing\nShared Spaces")
    const plainWords = makeCompositeEndCardProject({
      phone: undefined,
      plate: undefined,
      plateStyle: 'full',
      text: 'Introducing\nShared Spaces',
      headlinesByFormat: undefined,
      reveal: 'words',
      fadeInFrames: 16,
    });

    const parseDoc = (html: string) => new DOMParser().parseFromString(html, 'text/html');

    // Frame 0 in 16x9: risePx = Math.round(22 * Math.sqrt(1920/1080)) = 29px, opacity 0, ZERO clipping mask
    const htmlPlain0 = renderSequence(plainWords, 0, { layer: 'combined', format: '16x9' });
    const docPlain0 = parseDoc(htmlPlain0);
    const words0 = Array.from(docPlain0.querySelectorAll<HTMLElement>('[data-muse-card-word]'));
    expect(words0.map((el) => el.textContent)).toEqual(['Introducing', 'Shared', 'Spaces']);
    expect(htmlPlain0).not.toContain('clip-path');
    for (const w of words0) {
      expect(w.style.overflow).toBe('visible');
      expect(w.style.opacity).toBe('0');
      expect(w.style.transform).toBe('translateY(29px)');
    }

    // Frame 4 (mid-reveal): word 0 ("Introducing") is rising & fading smoothly between 0..1 with pixel translateY, ZERO clipping mask
    const htmlPlain4 = renderSequence(plainWords, 4, { layer: 'combined', format: '16x9' });
    const docPlain4 = parseDoc(htmlPlain4);
    const words4 = Array.from(docPlain4.querySelectorAll<HTMLElement>('[data-muse-card-word]'));
    expect(htmlPlain4).not.toContain('clip-path');
    const op0 = parseFloat(words4[0]!.style.opacity);
    const y0 = Number(words4[0]!.style.transform.match(/^translateY\(([0-9.]+)px\)$/)?.[1]);
    expect(op0).toBeGreaterThan(0);
    expect(op0).toBeLessThan(1);
    expect(y0).toBeGreaterThan(0);
    expect(y0).toBeLessThan(29);
    expect(words4[0]!.style.overflow).toBe('visible');

    // Frame 10 (word 0 already finished while word 2 still animating): finished word has opacity 1 and NO transform (never translateY(0px))
    const docPlain10 = parseDoc(renderSequence(plainWords, 10, { layer: 'combined', format: '16x9' }));
    const words10 = Array.from(docPlain10.querySelectorAll<HTMLElement>('[data-muse-card-word]'));
    expect(words10[0]!.style.opacity).toBe('1');
    expect(words10[0]!.style.transform).toBe('');

    // Frame 16 (reveal settled): plain text at opacity 1 with no word wrapper transforms and no clipping
    const htmlPlain16 = renderSequence(plainWords, 16, { layer: 'combined', format: '16x9' });
    const pPlain16 = parseDoc(htmlPlain16).querySelector<HTMLElement>('[data-muse-card-text="end-card"]')!;
    expect(htmlPlain16).not.toContain('clip-path');
    expect(pPlain16.style.opacity).toBe('1');
    expect(pPlain16.style.transform).toBe('');
    expect(pPlain16.querySelectorAll('[data-muse-card-word]')).toHaveLength(0);

    // 2. Inline plate pill matches the exact same unclipped floating Y-rise + fade (no scale pop, zero clip-path)
    const project = makeCompositeEndCardProject({ phone: undefined, reveal: 'words', fadeInFrames: 16 });
    const extractPillTag = (html: string): string => {
      const match = html.match(/<span[^>]*data-muse-card-plate="end-card"[^>]*>/);
      expect(match).not.toBeNull();
      return match![0];
    };

    // Frame 0: unclipped slot (overflow:visible, no clip-path), pill at +29px & opacity 0, no scale pop
    const f0 = renderSequence(project, 0, { layer: 'combined', format: '16x9' });
    const pill0 = extractPillTag(f0);
    expect(f0).not.toContain('clip-path');
    expect(f0).toMatch(/data-muse-card-plate-slot="primary"[^>]*overflow:visible/);
    expect(pill0).toContain('opacity:0');
    expect(pill0).toContain('transform:translateY(29px)');
    expect(pill0).not.toContain('scale(');

    // Frame 5 (mid-reveal): unclipped, partially risen from below, strictly pixel translateY with zero scale
    const f5 = renderSequence(project, 5, { layer: 'combined', format: '16x9' });
    const pill5 = extractPillTag(f5);
    expect(f5).not.toContain('clip-path');
    const riseMatch = pill5.match(/transform:translateY\(([0-9.]+)px\)/);
    expect(riseMatch).not.toBeNull();
    const midRise = Number(riseMatch![1]);
    expect(midRise).toBeGreaterThan(0);
    expect(midRise).toBeLessThan(29);
    expect(pill5).not.toContain('scale(');

    // Frame 16 (reveal settled): pill at opacity 1 with zero transform at rest
    const f16 = renderSequence(project, 16, { layer: 'combined', format: '16x9' });
    const pill16 = extractPillTag(f16);
    expect(f16).not.toContain('clip-path');
    expect(pill16).toContain('opacity:1');
    expect(pill16).not.toMatch(/\btransform:/);
    expect(pill16).not.toContain('translateY(');
    expect(pill16).not.toContain('scale(');
  });

  it('renders both primary {{plate}} and secondary {{plate2}} inline video pills on the end card', () => {
    const project = makeCompositeEndCardProject({
      phone: undefined,
      text: 'Bring your people {{plate}} and plans together, with Muse Network {{plate2}}.',
      headlinesByFormat: {
        '16x9': 'Bring your people {{plate}} and plans\ntogether, with Muse Network {{plate2}}.',
      },
      secondaryPlate: 'muses-clip',
      secondaryPlateCrop: { zoom: 1.5, x: 0.5, y: 0.48 },
      secondaryPlateSize: 1.28,
      secondaryPlateTrimInFrame: 6,
    });
    project.assets.push({
      id: 'muses-clip',
      kind: 'video',
      path: 'assets/plates/muses.mov',
      width: 1920,
      height: 1080,
      fps: 24,
      frameCount: 120,
      source: { type: 'generated' },
    });
    const timeline = buildTimeline(project);
    const ctx: FrameContextValue = {
      project,
      timeline,
      frame: 40,
      fps: project.fps,
      format: FORMATS['16x9'],
      locale: project.defaultLocale,
      mode: 'render',
      playing: false,
      layers: layerVisibility('combined'),
      assetUrl: (path) => '/' + encodeURI(path),
      frameSources: {
        'closing-clip': { urlPattern: '/cache/frames/closing/{frame}.jpg', frameCount: 120 },
        'muses-clip': { urlPattern: '/cache/frames/muses/{frame}.jpg', frameCount: 120 },
      },
      showPlaceholderLabels: false,
    };
    const html = renderToStaticMarkup(
      <FrameContext.Provider value={ctx}>
        <Sequence />
      </FrameContext.Provider>,
    );
    expect(html).toContain('data-muse-card-plate-slot="primary"');
    expect(html).toContain('data-muse-card-plate-slot="secondary"');
    expect(html).toContain('/cache/frames/closing/000052.jpg');
    expect(html).toContain('/cache/frames/muses/000046.jpg');
  });

  it('hides both inline pills and strips {{plate}} / {{plate2}} cleanly when showInlinePlates is false while preserving saved plate data', () => {
    const project = makeCompositeEndCardProject({
      phone: undefined,
      text: 'Bring your people {{plate}} and plans together, with Muse Network {{plate2}}.',
      headlinesByFormat: {
        '16x9': 'Bring your people {{plate}} and plans\ntogether, with Muse Network {{plate2}}.',
      },
      plateStyle: 'inline',
      showInlinePlates: false,
      secondaryPlate: 'muses-clip',
      secondaryPlateCrop: { zoom: 1.5, x: 0.5, y: 0.48 },
      secondaryPlateSize: 1.28,
      secondaryPlateTrimInFrame: 6,
    });
    project.assets.push({
      id: 'muses-clip',
      kind: 'video',
      path: 'assets/plates/muses.mov',
      width: 1920,
      height: 1080,
      fps: 24,
      frameCount: 120,
      source: { type: 'generated' },
    });

    // At rest (frame 40) and mid-reveal (frame 6): zero inline pills, zero raw tokens, clean centered copy with no stray space before punctuation
    for (const frame of [6, 40]) {
      const html = renderSequence(project, frame, { layer: 'combined', format: '16x9' });
      expect(html).toContain('data-muse-card-text="end-card"');
      expect(html).not.toContain('data-muse-card-plate-slot');
      expect(html).not.toContain('data-muse-card-plate-style="inline"');
      expect(html).not.toContain('{{plate}}');
      expect(html).not.toContain('{{plate2}}');
      expect(html).not.toContain('Muse Network .');
    }
    const settledHtml = renderSequence(project, 40, { layer: 'combined', format: '16x9' });
    expect(settledHtml).toContain('Bring your people and plans\ntogether, with Muse Network.');

    // Saved plate fields remain intact on the beat so toggling back ON restores both pills 1:1
    const beat = project.beats[0] as CardBeat;
    expect(beat.plate).toBe('closing-clip');
    expect(beat.secondaryPlate).toBe('muses-clip');
  });
});
