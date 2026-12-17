import { useCallback, useMemo, useState } from 'react';
import { useFrameContext } from '../../engine/FrameContext';
import type { Frame, SceneBeat } from '../../engine/schema';
import { resolveLines } from '../../engine/timeline';
import { layoutBubbles } from '../layout/bubbleLayout';
import { BubbleMeasureLayer, sameMeasuredBubbles, type MeasuredBubbles } from './BubbleMeasureLayer';
import { bubbleLines, bubbleSpecs, measureKey, sceneParticipants } from './specs';
import { SpeechBubble } from './SpeechBubble';

/**
 * Scene bubbles in two passes: hidden copies are measured first, then the laid-out bubbles render.
 * Both passes happen in the same commit (layout effect → sync re-render), so no frame shows unpositioned bubbles.
 */
export function SceneBubbles({ beat, frame }: { beat: SceneBeat; frame: Frame }) {
  const { project, format, locale, mode, fps, assetUrl } = useFrameContext();

  const lines = useMemo(
    () => bubbleLines(resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames)),
    [project, beat.conversation, beat.conversationStart, beat.durationFrames, locale],
  );
  const participants = useMemo(
    () => sceneParticipants(project, beat.conversation, locale, lines),
    [project, beat.conversation, locale, lines],
  );
  const speakerLabels = beat.speakerLabels !== false;
  const speakerAvatars = beat.speakerAvatars !== false;
  const specs = useMemo(
    () => bubbleSpecs(lines, participants, format, speakerLabels, project, speakerAvatars),
    [lines, participants, format, speakerLabels, project, speakerAvatars],
  );
  const key = useMemo(() => measureKey(specs, format.id, locale), [specs, format.id, locale]);

  const [measured, setMeasured] = useState<{ key: string; sizes: MeasuredBubbles } | null>(null);
  const onMeasured = useCallback(
    (sizes: MeasuredBubbles) =>
      setMeasured((prev) => (prev && prev.key === key && sameMeasuredBubbles(prev.sizes, sizes) ? prev : { key, sizes })),
    [key],
  );
  const sizes = measured && measured.key === key ? measured.sizes : null;

  const rects = useMemo(
    () => (sizes ? layoutBubbles({ lines, sizes: Object.values(sizes), format, participants }) : null),
    [sizes, lines, format, participants],
  );
  const specById = useMemo(() => new Map(specs.map((s) => [s.id, s])), [specs]);
  const drawOrder = useMemo(() => [...lines].sort((a, b) => a.inFrame - b.inFrame || a.index - b.index), [lines]);

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <BubbleMeasureLayer
        specs={specs}
        format={format.id}
        locale={locale}
        measureKey={key}
        onMeasured={onMeasured}
        holdRender={mode === 'render'}
        holdLabel={`scene-bubbles:${beat.id}`}
      />
      {rects && sizes
        ? drawOrder.map((line) => {
            const rect = rects[line.id];
            const size = sizes[line.id];
            const spec = specById.get(line.id);
            if (!rect || !size || !spec) return null;
            return (
              <SpeechBubble
                key={line.id}
                line={line}
                spec={spec}
                measured={size}
                rect={rect}
                frame={frame}
                beatDuration={beat.durationFrames}
                format={format.id}
                locale={locale}
                fps={fps}
                assetUrl={assetUrl}
              />
            );
          })
        : null}
    </div>
  );
}
