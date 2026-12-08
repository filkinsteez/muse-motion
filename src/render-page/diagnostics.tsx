import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useBubbleBoxes } from '../compositions/probe/LayoutProbe';
import type { BubbleBox } from '../engine/contracts';
import type { FormatId, Locale, Project } from '../engine/schema';
import { buildTimeline } from '../engine/timeline';

function hasSceneLines(project: Project): boolean {
  return buildTimeline(project).beats.some(({ beat }) => {
    if (beat.type !== 'scene') return false;
    return (project.conversations.find((c) => c.id === beat.conversation)?.lines.length ?? 0) > 0;
  });
}

function Probe(props: { project: Project; format: FormatId; locale: Locale; onBoxes: (boxes: BubbleBox[]) => void }): null {
  const boxes = useBubbleBoxes(props.project, props.format, props.locale);
  const { onBoxes } = props;
  useEffect(() => onBoxes(boxes), [boxes, onBoxes]);
  return null;
}

/**
 * Measures scene bubble boxes (for validate()) in a separate hidden root, so it can't touch captured frames.
 * Resolves undefined when measuring doesn't finish in time.
 */
export function measureBubbleBoxes(project: Project, format: FormatId, locale: Locale, timeoutMs = 10_000): Promise<BubbleBox[] | undefined> {
  if (!hasSceneLines(project)) return Promise.resolve([]);
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(host);
    const root = createRoot(host);
    let done = false;
    const finish = (boxes: BubbleBox[] | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // Unmounting inside this root's own commit makes React warn.
      queueMicrotask(() => {
        root.unmount();
        host.remove();
      });
      resolve(boxes);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    const onBoxes = (boxes: BubbleBox[]) => {
      if (boxes.length) finish(boxes);
    };
    root.render(<Probe project={project} format={format} locale={locale} onBoxes={onBoxes} />);
  });
}
