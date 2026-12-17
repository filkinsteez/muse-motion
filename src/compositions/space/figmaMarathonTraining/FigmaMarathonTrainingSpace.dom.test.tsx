import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaMarathonTrainingSpace, type FigmaMarathonTrainingSpaceProps } from './FigmaMarathonTrainingSpace';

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

function render(overrides: Partial<FigmaMarathonTrainingSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma marathon training dom');
  const props: FigmaMarathonTrainingSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-friends-trip',
    ...overrides,
  };
  act(() => root.render(<FigmaMarathonTrainingSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-marathon-training"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-marathon="${name}"]`);
const opacity = (screen: HTMLElement, name: string) => Number(part(screen, name)?.style.opacity);

describe('FigmaMarathonTrainingSpace', () => {
  it('keeps the lime race header and dark body painted from the first frame while the content waits', () => {
    const before = render({ frame: -1 });
    expect(before.style.width).toBe('393px');
    expect(before.style.height).toBe('852px');
    expect(before.style.background).toBe('rgb(5, 5, 5)');
    expect(part(before, 'race-countdown')!.parentElement!.style.background).toBe('rgb(191, 247, 72)');
    for (const name of ['log-run', 'leaderboard-title', 'sara-card', 'lauren-card', 'sara-pill']) {
      expect(opacity(before, name)).toBe(0);
    }
  });

  it('cascades the leaderboard cards, then lands the run pills in rank order with drawn checks', () => {
    const cascading = render({ frame: 20 });
    expect(opacity(cascading, 'sara-card')).toBeGreaterThan(opacity(cascading, 'ben-card'));
    expect(opacity(cascading, 'ben-card')).toBeGreaterThan(0);
    expect(opacity(cascading, 'lauren-card')).toBe(0);

    const cardsIn = render({ frame: 36 });
    expect(opacity(cardsIn, 'lauren-card')).toBe(1);
    expect(opacity(cardsIn, 'sara-pill')).toBeGreaterThan(0);
    expect(opacity(cardsIn, 'ben-pill')).toBe(0);

    const drawing = render({ frame: 42 });
    const saraStroke = part(drawing, 'sara-pill')!.querySelector('svg path');
    expect(saraStroke?.getAttribute('stroke')).toBe('#000000');
    expect(Number(saraStroke?.getAttribute('stroke-dashoffset'))).toBeGreaterThan(0);
    expect(part(drawing, 'ben-pill')!.querySelector('svg')).toBeNull();
    expect(opacity(drawing, 'ben-pill')).toBeGreaterThan(opacity(drawing, 'lauren-pill'));

    const end = render({ frame: spaceBuildEndFrame('figma-marathon-training', 24) });
    for (const id of ['sara', 'ben']) {
      const check = part(end, `${id}-pill`)!.querySelector('svg path');
      expect(check?.getAttribute('fill')).toBe('#000000');
      expect(check?.getAttribute('d')).toMatch(/^M10\.6696 2\.115C/);
    }
    expect(opacity(end, 'lauren-pill')).toBe(1);
    expect(part(end, 'lauren-pill')!.querySelector('svg')).toBeNull();
    expect(part(end, 'lauren-pill')!.textContent).toBe('Not logged yet');
    expect(end.querySelectorAll('mask').length).toBe(0);
  });

  it('shows the finished Figma frame when animate is false', () => {
    const still = render({ frame: 0, animate: false });
    expect(still.textContent).toContain('Marathon Training');
    expect(still.textContent).toContain('81 days to race day');
    expect(part(still, 'sara-card')!.textContent).toContain('18.4');
    expect(part(still, 'sara-pill')!.textContent).toBe('Logged today · 4.2 mi');
    expect(part(still, 'lauren-card')!.style.background).toBe('rgb(191, 247, 72)');
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('marathon shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={80}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-friends-trip"
          space="figma-marathon-training"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-marathon-training"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.textContent).toContain('Leaderboard');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
