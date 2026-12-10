import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerVisibility, type LayerId } from '../../engine/contracts';
import { createEmptyProject } from '../../engine/defaults';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { getFormat } from '../../engine/formats';
import type { Beat, CardBeat, PhoneBeat, Project, SceneBeat } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { TransitionWrap } from './TransitionWrap';

function renderWrapped(opts: {
  beat: Beat;
  frame: number;
  layer?: LayerId;
  formatId?: '16x9' | '9x16' | '4x5';
  children?: ReactNode;
}): string {
  const base = createEmptyProject('transition-wrap-test');
  const project: Project = {
    ...base,
    conversations: [{ id: 'c', variant: 'agent-agent', participants: [], lines: [] }],
    beats: [opts.beat],
  };
  const timeline = buildTimeline(project);
  const ctx: FrameContextValue = {
    project,
    timeline,
    frame: opts.frame,
    fps: project.fps,
    format: getFormat(opts.formatId ?? '16x9'),
    locale: 'en-US',
    mode: 'render',
    playing: false,
    layers: layerVisibility(opts.layer ?? 'combined'),
    assetUrl: (p) => `/${p}`,
    showPlaceholderLabels: false,
  };
  return renderToStaticMarkup(
    <FrameContext.Provider value={ctx}>
      <TransitionWrap beat={opts.beat} frame={opts.frame} durationFrames={opts.beat.durationFrames}>
        {opts.children ?? <div data-testid="child">Content</div>}
      </TransitionWrap>
    </FrameContext.Provider>,
  );
}

const basePhone: PhoneBeat = {
  id: 'p1',
  type: 'phone',
  durationFrames: 48,
  device: { kind: 'webgl3d' },
  entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
  layout: {},
  screen: [],
  screenStartFrame: 0,
  background: { kind: 'color', color: '#FFFFFF' },
};

const baseScene: SceneBeat = {
  id: 's1',
  type: 'scene',
  durationFrames: 48,
  plateLayout: {},
  conversation: 'c',
  characterZones: [],
};

const baseCard: CardBeat = {
  id: 'c1',
  type: 'card',
  durationFrames: 48,
  text: 'Muse',
  background: '#FFFFFF',
  color: '#111112',
};

describe('TransitionWrap DOM output', () => {
  it('applies Optics-Compensation SVG <feDisplacementMap> filter on active lens-warp frames across phone, scene, and card beats', () => {
    const warpOut = { kind: 'lens-warp' as const, direction: 'in' as const, durationFrames: 10, zoom: 2.05, warp: 0.7 };
    for (const beat of [
      { ...basePhone, outTransition: warpOut },
      { ...baseScene, outTransition: warpOut },
      { ...baseCard, outTransition: warpOut },
    ]) {
      const html = renderWrapped({ beat, frame: 47 });
      expect(html).toContain('data-muse-transition="in"');
      expect(html).toContain('data-muse-transition-edge="out"');
      expect(html).toContain('data-muse-transition-warp="lens-warp"');
      expect(html).toContain('filter:url(#muse-warp-');
      expect(html).toContain('color-interpolation-filters="sRGB"');
      expect(html).toContain('<feDisplacementMap');
      expect(html).toContain('<feImage');
      expect(html).toContain('data:image/png;base64,');
      expect(html).toContain('transform:scale(');
    }
  });

  it('renders zero filter and zero transform on settled frames while pre-warming <feImage> only for lens-warp beats', () => {
    const warpBeat: PhoneBeat = {
      ...basePhone,
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 2.05, warp: 0.65 },
    };
    const settled = renderWrapped({ beat: warpBeat, frame: 20 });
    expect(settled).not.toContain('data-muse-transition=');
    expect(settled).not.toContain('filter:url(#');
    expect(settled).not.toContain('transform:scale(');
    // Pre-warmed hidden `<svg>` `<defs>` is mounted so `<feImage>` is decoded before the warp starts.
    expect(settled).toContain('<feImage');

    // Beats with velocity or no transition mount ZERO `<svg>` filter definitions.
    const velBeat: PhoneBeat = {
      ...basePhone,
      outTransition: { kind: 'velocity', direction: 'in', durationFrames: 10, zoom: 2.05 },
    };
    const velActive = renderWrapped({ beat: velBeat, frame: 46 });
    expect(velActive).toContain('data-muse-transition="in"');
    expect(velActive).not.toContain('data-muse-transition-warp');
    expect(velActive).not.toContain('<svg');
    expect(velActive).not.toContain('filter:url(#');
    expect(velActive).toContain('transform:scale(');
  });

  it('preserves transparent alpha and omits RGB CA splitting on overlay layers (phone / bubbles)', () => {
    const warpBeat: PhoneBeat = {
      ...basePhone,
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 2.05, warp: 0.85 },
    };
    const opaqueHtml = renderWrapped({ beat: warpBeat, frame: 48, layer: 'combined' });
    expect(opaqueHtml).toContain('<feColorMatrix');
    expect(opaqueHtml).toContain('<feComposite');

    const overlayHtml = renderWrapped({ beat: warpBeat, frame: 48, layer: 'phone' });
    expect(overlayHtml).toContain('background:transparent');
    expect(overlayHtml).toContain('<feDisplacementMap');
    expect(overlayHtml).not.toContain('<feColorMatrix');
    expect(overlayHtml).not.toContain('<feComposite');
  });

  it('applies custom focusX/focusY transformOrigin and barrel pull-out preScale cleanly', () => {
    const pullIn: CardBeat = {
      ...baseCard,
      inTransition: {
        kind: 'lens-warp',
        direction: 'out',
        durationFrames: 10,
        zoom: 1.95,
        warp: 0.65,
        focusX: 0.35,
        focusY: 0.72,
      },
    };
    const html = renderWrapped({ beat: pullIn, frame: 1 });
    expect(html).toContain('data-muse-transition="out"');
    expect(html).toContain('data-muse-transition-edge="in"');
    expect(html).toContain('data-muse-transition-warp="lens-warp"');
    expect(html).toContain('transform-origin:35% 72%');
    expect(html).toContain('filter:url(#muse-warp-');

    // Early calm frame on outTransition stays filter-free (sub-pixel warp) while near-cut engages the optical filter.
    const outWarp: CardBeat = {
      ...baseCard,
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 12, zoom: 2.05, warp: 0.65 },
    };
    const earlyOut = renderWrapped({ beat: outWarp, frame: 38 }); // u = 2/12 = 0.167
    expect(earlyOut).toContain('data-muse-transition-edge="out"');
    expect(earlyOut).not.toContain('data-muse-transition-warp="lens-warp"');
    const peakOut = renderWrapped({ beat: outWarp, frame: 47 }); // u = 11/12 = 0.917
    expect(peakOut).toContain('data-muse-transition-warp="lens-warp"');
  });
});
