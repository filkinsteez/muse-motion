import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaSaturdayShoppingSpace, type FigmaSaturdayShoppingSpaceProps } from './FigmaSaturdayShoppingSpace';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(overrides: Partial<FigmaSaturdayShoppingSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma saturday shopping dom');
  const props: FigmaSaturdayShoppingSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-family-shopping',
    ...overrides,
  };
  act(() => root.render(<FigmaSaturdayShoppingSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-saturday-shopping"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-shopping="${name}"]`);

describe('FigmaSaturdayShoppingSpace', () => {
  it('cascades hero & 5 rows in, then animates Tomatoes check-off, strikethrough, counter, and footer', () => {
    const start = render({ frame: 0 });
    expect(start.style.width).toBe('393px');
    expect(start.style.height).toBe('852px');
    expect(Number(part(start, 'hero-card')?.style.opacity)).toBe(0);

    const beforePayoff = render({ frame: 44 });
    expect(Number(part(beforePayoff, 'row5')?.style.opacity)).toBe(1);
    expect(part(beforePayoff, 'count-before')?.textContent).toBe('1 of 5 in basket');
    expect(part(beforePayoff, 'count-after')).toBeNull();
    expect(part(beforePayoff, 'row1')?.querySelectorAll('svg').length).toBe(0);
    expect(part(beforePayoff, 'footer-before')?.textContent).toContain('Dan is shopping for Saturday');

    const end = render({ frame: spaceBuildEndFrame('figma-saturday-shopping', 24) });
    expect(part(end, 'row1')?.querySelectorAll('svg').length).toBe(1);
    expect(part(end, 'row1-strike')).not.toBeNull();
    expect(part(end, 'count-after')?.textContent).toBe('2 of 5 in basket');
    expect(part(end, 'footer-after')?.textContent).toContain('Dan added tomatoes to the basket');
    expect(end.querySelectorAll('mask').length).toBe(0);
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('shopping shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={90}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-family-shopping"
          space="figma-saturday-shopping"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-saturday-shopping"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.textContent).toContain('Saturday shopping');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
