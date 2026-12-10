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
