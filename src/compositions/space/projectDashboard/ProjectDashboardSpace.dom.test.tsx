import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { PROJECT_DASHBOARD_COPY } from './copy';
import { ProjectDashboardSpace, type ProjectDashboardSpaceProps } from './ProjectDashboardSpace';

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

function render(overrides: Partial<ProjectDashboardSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('project dashboard dom');
  const props: ProjectDashboardSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'overlay-dashboard',
    ...overrides,
  };
  act(() => root.render(<ProjectDashboardSpace {...props} />));
  return container.querySelector('[data-space-screen="project-dashboard"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-dash="${name}"]`);

describe('ProjectDashboardSpace', () => {
  it('renders Q1 Launch Dashboard at 72% readiness before the live milestone update', () => {
    const screen = render({ animate: false, state: 'before' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(part(screen, 'header')?.textContent).toContain(PROJECT_DASHBOARD_COPY.title);
    expect(part(screen, 'header')?.textContent).toContain(PROJECT_DASHBOARD_COPY.trendBadge);
    expect(part(screen, 'ring')?.textContent).toBe('72%');
    expect(part(screen, 'velocity-chart')?.querySelectorAll('rect').length).toBe(7);
    expect(part(screen, 'kpi')?.textContent).toContain(PROJECT_DASHBOARD_COPY.shippedBefore);
    expect(part(screen, 'tile-launch')?.textContent).toContain(PROJECT_DASHBOARD_COPY.launchCountdown);
    expect(part(screen, 'milestones')?.textContent).not.toContain(PROJECT_DASHBOARD_COPY.updatedBadge);
    expect(screen.querySelectorAll('[data-dash-badge="initial"]').length).toBe(5);
  });

  it('animates milestone check-off, sweeps KPI ring to 88%, and reveals Updated by Muse pill', () => {
    const start = render({ frame: 0 });
    expect(part(start, 'm2')?.querySelectorAll('svg').length).toBe(0);
    expect(part(start, 'ring')?.textContent).toBe('72%');

    const end = render({ frame: spaceBuildEndFrame('project-dashboard', 24) + 2 });
    expect(part(end, 'm2')?.querySelectorAll('svg').length).toBe(1);
    expect(part(end, 'ring')?.textContent).toBe('88%');
    expect(part(end, 'kpi')?.textContent).toContain(PROJECT_DASHBOARD_COPY.shippedAfter);
    expect(part(end, 'milestones')?.textContent).toContain(PROJECT_DASHBOARD_COPY.updatedBadge);
  });

  it('supports space:<beatId>:<key> localization overrides and registers in SharedSpace', () => {
    const project = createEmptyProject('dashboard shared');
    project.locales[project.defaultLocale].strings[spaceStringKey('overlay-dashboard', 'title')] = 'Home Reno Dashboard';
    act(() =>
      root.render(
        <SharedSpace
          frame={80}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-dashboard"
          space="project-dashboard"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="project-dashboard"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(part(screen, 'header')?.textContent).toContain('Home Reno Dashboard');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
