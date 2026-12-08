// Dev harness for the bubble layout probe: /dev/scene-probe.html?project=&format=&layer=&locale=&frame=
//   [&mode=render&frameSources=/cache/frames/<map>.json] [&overlay=0] [&scale=0.5 (stage scaled like the editor)]
// Draws useBubbleBoxes() rects (magenta), character zones (cyan), and the safe area (green) over the composition,
// and publishes window.__sceneProbe with probe-vs-rendered rect mismatches.
import { useLayoutEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { layerVisibility, type BubbleBox, type FrameSourceMap, type LayerId } from '../../../engine/contracts';
import { getPlateFit } from '../../../engine/defaults';
import { FORMAT_IDS, getFormat, type FormatSpec } from '../../../engine/formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue, type RenderMode } from '../../../engine/FrameContext';
import { normToRect, plateRect } from '../../../engine/geometry';
import { parseProject, type FormatId, type Project, type Rect } from '../../../engine/schema';
import { beatAt, buildTimeline, getAsset, type Timeline } from '../../../engine/timeline';
import { validate } from '../../../engine/validate';
import { loadFonts } from '../../../styles/fonts';
import { Composition } from '../../Composition';
import { formatSafeRect } from '../../layout/bubbleLayout';
import { useBubbleBoxes } from '../LayoutProbe';

interface RenderedRect { lineId: string; x: number; y: number; width: number; height: number }
export interface SceneProbeReport {
  frame: number;
  format: FormatId;
  boxes: BubbleBox[];
  visible: BubbleBox[];
  rendered: RenderedRect[];
  mismatches: string[];
  /** validate() bubble warnings for the whole project in this format and locale. */
  warnings: string[];
  zones: Rect[];
}

declare global {
  interface Window { __sceneProbe?: SceneProbeReport }
}

function zonesAt(project: Project, timeline: Timeline, frame: number, format: FormatSpec): Rect[] {
  const resolved = beatAt(timeline, frame);
  if (!resolved || resolved.beat.type !== 'scene') return [];
  const beat = resolved.beat;
  const plate = getAsset(project, beat.plate);
  const rect = plateRect({ width: plate?.width ?? format.width, height: plate?.height ?? format.height }, getPlateFit(beat, format), format);
  return beat.characterZones.map((zone) => normToRect(zone, rect));
}

function Harness(props: {
  project: Project;
  format: FormatId;
  layer: LayerId;
  locale: string;
  frame: number;
  mode: RenderMode;
  frameSources?: FrameSourceMap;
  overlay: boolean;
  scale: number;
}) {
  const { project, format, layer, locale, frame, mode, frameSources, overlay, scale } = props;
  const formatSpec = getFormat(format);
  const timeline = useMemo(() => buildTimeline(project), [project]);
  const value = useMemo<FrameContextValue>(
    () => ({
      project,
      timeline,
      frame,
      fps: project.fps,
      format: formatSpec,
      locale,
      mode,
      playing: false,
      layers: layerVisibility(layer),
      assetUrl: defaultAssetUrl,
      frameSources,
      showPlaceholderLabels: true,
    }),
    [project, timeline, frame, formatSpec, locale, mode, layer, frameSources],
  );
  const boxes = useBubbleBoxes(project, format, locale);
  const visible = boxes.filter((b) => frame >= b.visibleFrom && frame < b.visibleTo);
  const zones = useMemo(() => zonesAt(project, timeline, frame, formatSpec), [project, timeline, frame, formatSpec]);
  const warnings = useMemo(
    () =>
      validate({ project, format, locale, bubbleBoxes: boxes })
        .filter((w) => w.code.startsWith('bubble-'))
        .map((w) => `${w.code}: ${w.message}`),
    [project, format, locale, boxes],
  );
  const safe = formatSafeRect(formatSpec);

  useLayoutEffect(() => {
    const composition = document.querySelector('[data-muse-composition]');
    if (!composition) return;
    const origin = composition.getBoundingClientRect();
    const rendered: RenderedRect[] = Array.from(document.querySelectorAll<HTMLElement>('[data-bubble-line]')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        lineId: el.dataset.bubbleLine ?? '',
        x: (r.left - origin.left) / scale,
        y: (r.top - origin.top) / scale,
        width: r.width / scale,
        height: r.height / scale,
      };
    });
    const mismatches: string[] = [];
    for (const box of visible) {
      const r = rendered.find((x) => x.lineId === box.lineId);
      if (!r) {
        mismatches.push(`${box.lineId}: probe box visible but no rendered bubble`);
        continue;
      }
      const d = [r.x - box.rect.x, r.y - box.rect.y, r.width - box.rect.width, r.height - box.rect.height];
      if (d.some((v) => Math.abs(v) > 1)) mismatches.push(`${box.lineId}: rendered - probe = [${d.map((v) => v.toFixed(1)).join(', ')}]`);
    }
    for (const r of rendered) {
      if (!visible.some((b) => b.lineId === r.lineId)) mismatches.push(`${r.lineId}: rendered but no visible probe box`);
    }
    window.__sceneProbe = { frame, format, boxes, visible, rendered, mismatches, warnings, zones };
  });

  const outline = (r: Rect, color: string, dash: string, key: string) => (
    <rect key={key} x={r.x} y={r.y} width={r.width} height={r.height} fill="none" stroke={color} strokeWidth={3} strokeDasharray={dash} />
  );

  return (
    <div style={{ position: 'relative', width: formatSpec.width, height: formatSpec.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
      <FrameContext.Provider value={value}>
        <Composition />
      </FrameContext.Provider>
      {overlay ? (
        <svg width={formatSpec.width} height={formatSpec.height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
          {outline(safe, '#16a34a', '14 10', 'safe')}
          {zones.map((z, i) => outline(z, '#0891b2', '8 6', `zone-${i}`))}
          {visible.map((b) => outline(b.rect, '#db2777', '4 4', `box-${b.lineId}`))}
        </svg>
      ) : null}
    </div>
  );
}

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const projectUrl = params.get('project') ?? '/projects/parents-school-pickup.muse.json';
  const format = (params.get('format') ?? '9x16') as FormatId;
  if (!FORMAT_IDS.includes(format)) throw new Error(`Unknown format: ${format}`);
  const layer = (params.get('layer') ?? 'combined') as LayerId;
  const mode: RenderMode = params.get('mode') === 'render' ? 'render' : 'preview';
  const frameSourcesUrl = params.get('frameSources');
  const [project, frameSources] = await Promise.all([
    fetch(projectUrl, { cache: 'no-store' }).then((r) => r.json()).then(parseProject),
    frameSourcesUrl ? (fetch(frameSourcesUrl, { cache: 'no-store' }).then((r) => r.json()) as Promise<FrameSourceMap>) : undefined,
  ]);
  await loadFonts();
  const container = document.getElementById('root');
  if (!container) throw new Error('scene-probe.html is missing #root');
  createRoot(container).render(
    <Harness
      project={project}
      format={format}
      layer={layer}
      locale={params.get('locale') || project.defaultLocale}
      frame={Number(params.get('frame') ?? '0')}
      mode={mode}
      frameSources={frameSources}
      overlay={params.get('overlay') !== '0'}
      scale={Number(params.get('scale') ?? '1') || 1}
    />,
  );
}

void main();
