import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { BubbleBox } from '../../engine/contracts';
import { getFormat, type FormatSpec } from '../../engine/formats';
import type { FormatId, Locale, Participant, Project, SceneBeat } from '../../engine/schema';
import { buildTimeline, resolveLines, type ResolvedBeat, type ResolvedLine } from '../../engine/timeline';
import { BubbleMeasureLayer, type MeasuredBubbles } from '../bubbles/BubbleMeasureLayer';
import { bubbleLines, bubbleSpecs, measureKey, sceneParticipants, type BubbleSpec } from '../bubbles/specs';
import { layoutBubbles, lineVisibleFrom } from '../layout/bubbleLayout';

export interface ScenePlan {
  resolved: ResolvedBeat;
  beat: SceneBeat;
  lines: ResolvedLine[];
  participants: Participant[];
  specs: BubbleSpec[];
}

export function probeId(beatId: string, lineId: string): string {
  return `${beatId}\u241F${lineId}`;
}

/** The same lines, participants, and bubble specs SceneBubbles builds, for every scene beat in the timeline. */
export function planScenes(project: Project, format: FormatSpec, locale: Locale): ScenePlan[] {
  const plans: ScenePlan[] = [];
  for (const resolved of buildTimeline(project).beats) {
    const beat = resolved.beat;
    if (beat.type !== 'scene') continue;
    const lines = bubbleLines(resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames));
    const participants = sceneParticipants(project, beat.conversation, locale, lines);
    const specs = bubbleSpecs(lines, participants, format, beat.speakerLabels !== false, project, beat.speakerAvatars !== false);
    plans.push({ resolved, beat, lines, participants, specs });
  }
  return plans;
}

/** Lays out each scene beat from measured sizes (keyed by probeId) and returns boxes in absolute frames. */
export function boxesFromSizes(plans: ScenePlan[], sizes: MeasuredBubbles, format: FormatSpec): BubbleBox[] {
  const boxes: BubbleBox[] = [];
  for (const plan of plans) {
    const beatSizes = plan.specs.flatMap((spec) => {
      const measured = sizes[probeId(plan.beat.id, spec.id)];
      return measured ? [{ lineId: spec.id, width: measured.width, height: measured.height }] : [];
    });
    const rects = layoutBubbles({ lines: plan.lines, sizes: beatSizes, format, participants: plan.participants });
    const { start, end } = plan.resolved;
    for (const line of plan.lines) {
      const rect = rects[line.id];
      if (!rect) continue;
      const visibleFrom = Math.max(start, start + lineVisibleFrom(line));
      const visibleTo = Math.min(end, start + line.outFrame);
      if (visibleTo <= visibleFrom) continue;
      boxes.push({ beatId: plan.beat.id, lineId: line.id, speaker: line.speaker.id, rect, visibleFrom, visibleTo });
    }
  }
  return boxes;
}

interface Measured { format: FormatId; locale: Locale; sizes: MeasuredBubbles }

/**
 * Bubble boxes for every enabled scene beat, measured offscreen with the composition's own bubble styles.
 * Re-measures when the project, format, or locale change and after web fonts finish loading.
 */
export function useBubbleBoxes(project: Project, format: FormatId, locale: Locale): BubbleBox[] {
  const formatSpec = getFormat(format);
  const plans = useMemo(() => planScenes(project, formatSpec, locale), [project, formatSpec, locale]);
  const specs = useMemo(() => plans.flatMap((p) => p.specs.map((s) => ({ ...s, id: probeId(p.beat.id, s.id) }))), [plans]);
  const key = useMemo(() => measureKey(specs, format, locale), [specs, format, locale]);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const rootRef = useRef<Root | null>(null);

  useEffect(() => {
    const host = document.createElement('div');
    host.setAttribute('data-muse-layout-probe', '');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(host);
    const root = createRoot(host);
    rootRef.current = root;
    return () => {
      rootRef.current = null;
      // Unmounting synchronously inside another root's commit makes React warn.
      queueMicrotask(() => {
        root.unmount();
        host.remove();
      });
    };
  }, []);

  useEffect(() => {
    rootRef.current?.render(
      <BubbleMeasureLayer
        specs={specs}
        format={format}
        locale={locale}
        measureKey={key}
        onMeasured={(sizes) => setMeasured({ format, locale, sizes })}
      />,
    );
  }, [specs, format, locale, key]);

  return useMemo(() => {
    if (!measured || measured.format !== format || measured.locale !== locale) return [];
    return boxesFromSizes(plans, measured.sizes, formatSpec);
  }, [measured, format, locale, plans, formatSpec]);
}
