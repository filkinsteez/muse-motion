import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { continueRender, delayRender } from '../../engine/readiness';
import type { MeasuredBox, ThreadLayout } from './animation';

function readLayout(list: HTMLElement): ThreadLayout {
  const rows: MeasuredBox[] = [];
  let footer: MeasuredBox | null = null;
  for (const child of Array.from(list.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const box = { top: child.offsetTop, height: child.offsetHeight };
    if (child.hasAttribute('data-thread-row')) rows.push(box);
    else if (child.hasAttribute('data-thread-footer')) footer = box;
  }
  return { rows, footer };
}

function sameBox(a: MeasuredBox | null, b: MeasuredBox | null): boolean {
  if (!a || !b) return a === b;
  return a.top === b.top && a.height === b.height;
}

function sameLayout(a: ThreadLayout, b: ThreadLayout): boolean {
  return a.rows.length === b.rows.length && a.rows.every((row, i) => sameBox(row, b.rows[i])) && sameBox(a.footer, b.footer);
}

// Pass 1 lays out every row (unrevealed rows keep their slot, hidden), this hook measures before paint,
// pass 2 applies the scroll. offsetTop/offsetHeight ignore the transforms PhoneBeat and the reveal add.
// Re-measures on every commit and on resize (font swaps); in render mode it holds readiness until the
// document fonts have settled and a post-font measurement has committed.
export function useThreadLayout(
  listRef: RefObject<HTMLElement | null>,
  holdsReadiness: boolean,
  childrenKey: string,
): ThreadLayout | null {
  const [layout, setLayout] = useState<ThreadLayout | null>(null);

  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const next = readLayout(list);
    setLayout((prev) => (prev && sameLayout(prev, next) ? prev : next));
  }, [listRef]);

  useLayoutEffect(measure);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(list);
    for (const child of Array.from(list.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [listRef, measure, childrenKey]);

  useLayoutEffect(() => {
    if (!holdsReadiness) return;
    const handle = delayRender('thread layout');
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      continueRender(handle);
    };
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    (fonts ? fonts.ready : Promise.resolve()).then(() => {
      if (released) return;
      flushSync(measure);
      release();
    }, release);
    return release;
  }, [holdsReadiness, measure]);

  return layout;
}
