import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { MEAL_PLANNER_COPY } from './copy';
import { MealPlannerSpace, type MealPlannerSpaceProps } from './MealPlannerSpace';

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

function render(overrides: Partial<MealPlannerSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('meal planner dom');
  const props: MealPlannerSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'overlay-meal-planner',
    ...overrides,
  };
  act(() => root.render(<MealPlannerSpace {...props} />));
  return container.querySelector('[data-space-screen="meal-planner"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-meal="${name}"]`);

describe('MealPlannerSpace', () => {
  it('renders Weekly Meal Planner with Tonight’s Dinner, This Week, and Grocery List using monogram badges only', () => {
    const screen = render({ animate: false, state: 'before' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(part(screen, 'header')?.textContent).toContain(MEAL_PLANNER_COPY.title);
    expect(part(screen, 'tonight')?.textContent).toContain(MEAL_PLANNER_COPY.tonightTitle);
    expect(part(screen, 'tonight')?.textContent).toContain(MEAL_PLANNER_COPY.tonightReady);
    expect(part(screen, 'tonight')?.querySelector('img')?.getAttribute('src')).toBe('/assets/figma/space/assets/meal-salmon-hero.png');
    expect(part(screen, 'week')?.textContent).toContain(MEAL_PLANNER_COPY.day1Title);
    expect(part(screen, 'week')?.textContent).toContain(MEAL_PLANNER_COPY.day2Title);
    expect(part(screen, 'day1')?.querySelector('img')?.getAttribute('src')).toBe('/assets/figma/space/assets/meal-tacos-thumb.png');
    expect(part(screen, 'day2')?.querySelector('img')?.getAttribute('src')).toBe('/assets/figma/space/assets/meal-pasta-thumb.png');
    expect(part(screen, 'groceries')?.textContent).toContain(MEAL_PLANNER_COPY.grocery1);
    expect(part(screen, 'groceries')?.textContent).not.toContain(MEAL_PLANNER_COPY.groceryAddedBadge);
    expect(screen.querySelectorAll('[data-meal-badge="initial"]').length).toBe(8);
  });

  it('animates grocery check-offs and reveals the Added by Muse pill by spaceBuildEndFrame', () => {
    const start = render({ frame: 0 });
    expect(part(start, 'grocery1')?.querySelectorAll('svg').length).toBe(0);

    const end = render({ frame: spaceBuildEndFrame('meal-planner', 24) + 2 });
    expect(part(end, 'grocery1')?.querySelectorAll('svg').length).toBe(1);
    expect(part(end, 'grocery2')?.querySelectorAll('svg').length).toBe(1);
    expect(part(end, 'groceries')?.textContent).toContain(MEAL_PLANNER_COPY.groceryAddedBadge);
  });

  it('supports space:<beatId>:<key> overrides and registers cleanly in SharedSpace', () => {
    const project = createEmptyProject('meal shared');
    project.locales[project.defaultLocale].strings[spaceStringKey('overlay-meal-planner', 'tonightTitle')] = 'Miso Glazed Cod';
    act(() =>
      root.render(
        <SharedSpace
          frame={80}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-meal-planner"
          space="meal-planner"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="meal-planner"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(part(screen, 'tonight')?.textContent).toContain('Miso Glazed Cod');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
