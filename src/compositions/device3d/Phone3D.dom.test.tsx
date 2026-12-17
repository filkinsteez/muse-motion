import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { BeatContext, FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { FORMATS } from '../../engine/formats';
import { parseProject, type PhoneBeat, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { validate } from '../../engine/validate';
import { PhoneBeatView } from '../beats/PhoneBeat';
import { Sequence } from '../Sequence';
import { FINISH_PRESETS } from './specs';

function make3DProject(beatOverrides: Partial<PhoneBeat> = {}): Project {
  const base = createEmptyProject('phone-3d-test');
  const beat: PhoneBeat = {
    id: 'phone-3d',
    type: 'phone',
    durationFrames: 96,
    device: { kind: 'webgl3d', finish: 'natural-titanium' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
    layout: { '9x16': { cx: 540, cy: 910, height: 1520 } },
    screen: [{ kind: 'thread', atFrame: 0, conversation: 'req', template: 'conversationHistory' }],
    screenStartFrame: 24,
    background: { kind: 'color', color: '#FFFFFF' },
    contactShadow: true,
    ...beatOverrides,
  };
  return parseProject({
    ...base,
    participants: [
      {
        id: 'you',
        kind: 'user',
        displayName: 'Maya',
        ownerLabel: 'You',
        color: { bubbleFill: '#fff', bubbleText: '#111', label: '#111' },
        sceneAnchors: {},
      },
    ],
    conversations: [
      {
        id: 'req',
        variant: 'agent-agent',
        participants: ['you'],
        lines: [{ id: 'l1', speaker: 'you', text: 'Check pickup.', inFrame: 0 }],
      },
    ],
    beats: [beat],
  });
}

function renderBeat(project: Project, frame: number, layer: LayerId = 'combined', showPlaceholderLabels = true): string {
  const timeline = buildTimeline(project);
  const resolved = timeline.beats[0]!;
  const beat = resolved.beat as PhoneBeat;
  const ctx: FrameContextValue = {
    project,
    timeline,
    frame,
    fps: project.fps,
    format: FORMATS['9x16'],
    locale: project.defaultLocale,
    mode: 'preview',
    playing: false,
    layers: layerVisibility(layer),
    assetUrl: (p) => '/' + encodeURI(p),
    showPlaceholderLabels,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <BeatContext.Provider value={{ resolved, frame }}>
        <PhoneBeatView beat={beat} />
      </BeatContext.Provider>
    </FrameContext.Provider>,
  );
}

describe('Phone3D SSR/validation integration', () => {
  it('renders webgl3d phone beat cleanly across layers without throwing when WebGL is unavailable', () => {
    const project = make3DProject();
    const combined = renderBeat(project, 24, 'combined');
    expect(combined).toContain('data-device-kind="webgl3d"');
    expect(combined).toContain('data-device-finish="natural-titanium"');
    expect(combined).toContain('Check pickup.');
    expect(combined).not.toContain('PLACEHOLDER DEVICE');

    const phoneOnly = renderBeat(project, 24, 'phone');
    expect(phoneOnly).toContain('data-device-kind="webgl3d"');

    const bubblesOnly = renderBeat(project, 24, 'bubbles');
    expect(bubblesOnly).not.toContain('data-device-kind="webgl3d"');
  });

  it('hides all on-screen placeholder pills when showPlaceholderLabels is false', () => {
    const base = make3DProject();
    const withAgentUser: Project = {
      ...base,
      conversations: base.conversations.map((c) => ({ ...c, variant: 'agent-user' as const })),
    };
    expect(renderBeat(withAgentUser, 24, 'combined', true)).toContain('PLACEHOLDER');
    expect(renderBeat(withAgentUser, 24, 'combined', false)).not.toContain('PLACEHOLDER');
  });

  it('does not emit a placeholder device warning for webgl3d and validates optional modelAsset', () => {
    const clean = make3DProject();
    const warnings = validate({ project: clean, format: '9x16', locale: 'en-US' });
    expect(warnings.some((w) => w.code === 'placeholder')).toBe(false);

    const missingGlb = make3DProject({
      device: { kind: 'webgl3d', finish: 'silver', modelAsset: 'missing-glb-id' },
    });
    const missingWarnings = validate({ project: missingGlb, format: '9x16', locale: 'en-US' });
    expect(missingWarnings.some((w) => w.code === 'missing-asset' && w.message.includes('missing-glb-id'))).toBe(true);
  });

  it('supports all 6 studio anodized finishes with distinct palettes and renders dual-phone depth sorting + opacity without CSS blur', () => {
    const anodized = ['obsidian', 'cobalt', 'terracotta', 'alpine-sage', 'deep-plum', 'starlight-cream'] as const;
    for (const finish of anodized) {
      expect(FINISH_PRESETS[finish]).toBeDefined();
      const proj = make3DProject({ device: { kind: 'webgl3d', finish } });
      expect(renderBeat(proj, 24)).toContain(`data-device-finish="${finish}"`);
    }

    const base = createEmptyProject('dual-seq-test');
    const dualProject = parseProject({
      ...base,
      formats: ['16x9'],
      beats: [{ id: 'bg', type: 'card', durationFrames: 120, text: 'Dual', background: '#FFFFFF', color: '#111112' }],
      deviceOverlays: [
        {
          id: 'phone-a',
          label: 'Phone A',
          startFrame: 0,
          durationFrames: 120,
          lane: 0,
          zOrder: 0,
          device: { kind: 'webgl3d', finish: 'cobalt' },
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
          poses: [
            {
              id: 'swap-a',
              startFrame: 40,
              durationFrames: 24,
              easing: 'easeInOutCubic',
              layout: { '16x9': { cx: 630, cy: 560, height: 670 } },
              depth: -1,
              arcX: -0.55,
              opacity: 0.55,
            },
          ],
          screen: [],
          screenStartFrame: 0,
        },
        {
          id: 'phone-b',
          label: 'Phone B',
          startFrame: 0,
          durationFrames: 120,
          lane: 1,
          zOrder: 1,
          device: { kind: 'webgl3d', finish: 'terracotta' },
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          layout: { '16x9': { cx: 1290, cy: 560, height: 670 } },
          poses: [
            { id: 'init-b', startFrame: 0, durationFrames: 0, easing: 'easeInOutCubic', depth: -1, opacity: 0.55 },
            {
              id: 'swap-b',
              startFrame: 40,
              durationFrames: 24,
              easing: 'easeInOutCubic',
              layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
              depth: 0,
              arcX: 0.55,
              opacity: 1,
            },
          ],
          screen: [],
          screenStartFrame: 0,
        },
      ],
    });

    const renderSeqAt = (frame: number) => {
      const timeline = buildTimeline(dualProject);
      const ctx: FrameContextValue = {
        project: dualProject,
        timeline,
        frame,
        fps: dualProject.fps,
        format: FORMATS['16x9'],
        locale: dualProject.defaultLocale,
        mode: 'preview',
        playing: false,
        layers: layerVisibility('combined'),
        assetUrl: (p) => '/' + encodeURI(p),
        showPlaceholderLabels: false,
      };
      return renderToStaticMarkup(
        <FrameContext.Provider value={ctx}>
          <Sequence />
        </FrameContext.Provider>,
      );
    };

    const pre = renderSeqAt(20);
    expect(pre).toContain('data-device-overlay="phone-b" data-device-zindex="20"');
    expect(pre).toContain('data-device-overlay="phone-a" data-device-zindex="21"');
    expect(pre).toContain('opacity:0.55');
    expect(pre).toContain('data-depth-shadow="true"');
    expect(pre).not.toContain('blur(');

    const post = renderSeqAt(70);
    expect(post).toContain('data-device-overlay="phone-a" data-device-zindex="20"');
    expect(post).toContain('data-device-overlay="phone-b" data-device-zindex="21"');
    expect(post).toContain('opacity:0.55');
    expect(post).toContain('data-depth-shadow="true"');
    expect(post).not.toContain('blur(');
  });

  it('overscans the Phone3D WebGL canvas host during pull-out / dive-in (<1x) transitions and keeps settled/zoom-in frames exact', () => {
    const project = make3DProject({
      durationFrames: 97,
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: -10, height: 2060 } },
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 1.55, warp: 0.65 },
      outTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 10, zoom: 1.8, warp: 0.72 },
    });

    const render16x9Sequence = (proj: Project, frame: number) => {
      const timeline = buildTimeline(proj);
      const ctx: FrameContextValue = {
        project: proj,
        timeline,
        frame,
        fps: proj.fps,
        format: FORMATS['16x9'],
        locale: proj.defaultLocale,
        mode: 'render',
        playing: false,
        layers: layerVisibility('combined'),
        assetUrl: (p) => '/' + encodeURI(p),
        showPlaceholderLabels: false,
      };
      return renderToStaticMarkup(
        <FrameContext.Provider value={ctx}>
          <Sequence />
        </FrameContext.Provider>,
      );
    };

    const extractHostStyle = (html: string) => {
      const m = /data-phone3d-canvas-host="" style="([^"]+)"/.exec(html);
      expect(m).not.toBeNull();
      const s = m![1]!;
      const num = (prop: string) => {
        const pm = new RegExp(`(?:^|;)${prop}:(-?[0-9.]+)(?:px)?(?:;|$)`).exec(s);
        expect(pm).not.toBeNull();
        return Number(pm![1]);
      };
      return { left: num('left'), top: num('top'), width: num('width'), height: num('height') };
    };

    // Settled frame: exact 1920x1080 canvas host at (0, 0)
    expect(extractHostStyle(render16x9Sequence(project, 40))).toEqual({
      left: 0,
      top: 0,
      width: 1920,
      height: 1080,
    });

    // Pull-out lens-warp tail (effectiveScale < 1): canvas host overscans past all 4 edges!
    const pullOut = extractHostStyle(render16x9Sequence(project, 96));
    expect(pullOut.left).toBeLessThan(-200);
    expect(pullOut.top).toBeLessThan(-100);
    expect(pullOut.width).toBeGreaterThan(2400);
    expect(pullOut.height).toBeGreaterThan(1350);
    expect(pullOut.width / pullOut.height).toBeCloseTo(16 / 9, 3);

    // Dive-in lens-warp entry (effectiveScale < 1): canvas host overscans so rising bottom bezel never clips!
    const diveIn = extractHostStyle(render16x9Sequence(project, 0));
    expect(diveIn.left).toBeLessThan(-200);
    expect(diveIn.top).toBeLessThan(-100);
    expect(diveIn.width).toBeGreaterThan(2400);
    expect(diveIn.height).toBeGreaterThan(1350);

    // Zoom-in transition (effectiveScale > 1): stays exact 1920x1080 at (0, 0).
    const zoomInProject = make3DProject({
      durationFrames: 97,
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: -10, height: 2060 } },
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 1.8, warp: 0.72 },
    });
    expect(extractHostStyle(render16x9Sequence(zoomInProject, 96))).toEqual({
      left: 0,
      top: 0,
      width: 1920,
      height: 1080,
    });

    // Velocity pull-out (scale < 1, no SVG filter) also overscans cleanly.
    const velPullOutProject = make3DProject({
      durationFrames: 48,
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: -10, height: 2060 } },
      outTransition: { kind: 'velocity', direction: 'out', durationFrames: 10, zoom: 1.8 },
    });
    const velPullOut = extractHostStyle(render16x9Sequence(velPullOutProject, 47));
    expect(velPullOut.left).toBeLessThan(-200);
    expect(velPullOut.top).toBeLessThan(-100);
    expect(velPullOut.width).toBeGreaterThan(2400);
  });

  it('uses 1x (393x852) DOM rasterization for 16:9 full-phone framing and 2x (786x1704) Retina for 9:16 / close-ups', () => {
    const project = make3DProject({
      layout: {
        '9x16': { cx: 540, cy: 910, height: 1520 },
        '16x9': { cx: 960, cy: 624, height: 820 },
      },
    });
    const html9x16 = renderBeat(project, 24);
    expect(html9x16).toContain('width:786px;height:1704px');

    const timeline = buildTimeline(project);
    const resolved = timeline.beats[0]!;
    const beat = resolved.beat as PhoneBeat;
    const ctx16: FrameContextValue = {
      project,
      timeline,
      frame: 24,
      fps: project.fps,
      format: FORMATS['16x9'],
      locale: project.defaultLocale,
      mode: 'render',
      playing: false,
      layers: layerVisibility('combined'),
      assetUrl: (p) => '/' + encodeURI(p),
      showPlaceholderLabels: false,
    };
    const html16x9 = renderToStaticMarkup(
      <FrameContext.Provider value={ctx16}>
        <BeatContext.Provider value={{ resolved, frame: 24 }}>
          <PhoneBeatView beat={beat} />
        </BeatContext.Provider>
      </FrameContext.Provider>,
    );
    expect(html16x9).toContain('width:393px;height:852px');
    expect(html16x9).not.toContain('width:786px;height:1704px');
  });
});
