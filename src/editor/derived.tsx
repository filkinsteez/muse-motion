import { useEffect } from 'react';
import { useBubbleBoxes } from '../compositions/probe/LayoutProbe';
import type { BubbleBox } from '../engine/contracts';
import { localeSampleText } from '../engine/locale';
import type { FormatId, Locale, Project } from '../engine/schema';
import { loadFonts } from '../styles/fonts';
import { useDebouncedValue } from './hooks';
import { getState, setState, useEditor } from './store';
import { ErrorBoundary } from './ui/panel';

function sameBoxes(a: BubbleBox[], b: BubbleBox[]): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Offscreen bubble measurement for the current format/locale; feeds stage drag-to-pin. */
function BubbleBoxesProbe({ project, format, locale }: { project: Project; format: FormatId; locale: Locale }) {
  const boxes = useBubbleBoxes(project, format, locale);
  useEffect(() => {
    if (!sameBoxes(getState().bubbleBoxes, boxes)) setState({ bubbleBoxes: boxes });
  }, [boxes]);
  return null;
}

export function DerivedData() {
  const project = useEditor((s) => s.project);
  const projectId = project?.id;
  const format = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const debounced = useDebouncedValue(project, 120);
  const probeProject = debounced && project && debounced.id === project.id ? debounced : project;

  // Noto Sans JP ships as subsets, so load again with each language's characters.
  useEffect(() => {
    const p = getState().project;
    void loadFonts({ text: p ? localeSampleText(p, locale) : undefined }).catch(() => undefined);
  }, [projectId, locale]);

  if (!probeProject) return null;
  return (
    <ErrorBoundary label="Bubble measurement" compact resetKey={`${probeProject.id}:${format}:${locale}`}>
      <BubbleBoxesProbe project={probeProject} format={format} locale={locale} />
    </ErrorBoundary>
  );
}
