import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { GIRLS_COPY } from './copy';
import { GirlsMountainWeekendSpace, type GirlsMountainWeekendSpaceProps } from './GirlsMountainWeekendSpace';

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

function render(overrides: Partial<GirlsMountainWeekendSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('girls weekend dom');
  const props: GirlsMountainWeekendSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'space-payoff',
    ...overrides,
  };
  act(() => root.render(<GirlsMountainWeekendSpace {...props} />));
  return container.querySelector('[data-space-screen="girls-mountain-weekend"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-girls="${name}"]`);

describe('GirlsMountainWeekendSpace', () => {
  it('renders Cabin Booked and Grocery List before the Hikes module is added', () => {
    const screen = render({ animate: false, state: 'before' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(part(screen, 'cabin')?.textContent).toContain(GIRLS_COPY.cabinBooked);
    expect(part(screen, 'cabin')?.textContent).toContain(GIRLS_COPY.cabinName);
    expect(part(screen, 'groceries')?.textContent).toContain(GIRLS_COPY.grocery1);
    expect(part(screen, 'hikes')).toBeNull();
  });

  it('animates Grocery check-off and inserts the Hikes nearby module with three trails', () => {
    expect(part(render({ frame: 0 }), 'hikes')).toBeNull();
    const mid = render({ frame: 36 });
    expect(part(mid, 'hikes')).not.toBeNull();
    expect(part(mid, 'grocery1')?.querySelectorAll('svg').length).toBe(1);

    const end = render({ frame: spaceBuildEndFrame('girls-mountain-weekend', 24) + 4 });
    expect(part(end, 'hikes')?.textContent).toContain(GIRLS_COPY.hikesAddedBadge);
    expect(part(end, 'hike1')?.textContent).toContain(GIRLS_COPY.hike1Name);
    expect(part(end, 'hike2')?.textContent).toContain(GIRLS_COPY.hike2Name);
    expect(part(end, 'hike3')?.textContent).toContain(GIRLS_COPY.hike3Name);
  });

  it('supports space:<beatId>:<key> localization overrides and registers in SharedSpace', () => {
    const project = createEmptyProject('girls shared');
    project.locales[project.defaultLocale].strings[spaceStringKey('space-payoff', 'cabinName')] = 'Cedar Ridge Cabin';
    act(() =>
      root.render(
        <SharedSpace
          frame={90}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="space-payoff"
          space="girls-mountain-weekend"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="girls-mountain-weekend"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(part(screen, 'cabin')?.textContent).toContain('Cedar Ridge Cabin');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });

  it('renders Figma initial badges when human photos are absent or showHumanPhotos is false, and uses avatar-spaces-muse-left in SpaceNavBar', () => {
    // 1. Without human avatar assets: all member badges render M / A / S initials with zero human photo <img>
    const withoutAssets = render({ animate: false, state: 'hikes-added' });
    const initialBadges = Array.from(withoutAssets.querySelectorAll<HTMLElement>('[data-girls-member-badge]'));
    expect(initialBadges.length).toBe(6); // 3 in header + 3 in grocery rows
    expect(initialBadges.every((el) => el.dataset.girlsMemberBadge === 'initial')).toBe(true);
    expect(initialBadges.map((el) => el.textContent)).toEqual(['M', 'A', 'S', 'A', 'M', 'S']);

    // 2. With human & Muse assets present: SpaceNavBar uses avatar-spaces-muse-left and showHumanPhotos: false forces crisp initial badges
    const project = createEmptyProject('girls assets');
    project.assets.push(
      { id: 'avatar-spaces-maya', kind: 'avatar', path: 'assets/avatars/maya.png', width: 512, height: 512, source: { type: 'generated' } },
      { id: 'avatar-spaces-ally', kind: 'avatar', path: 'assets/avatars/ally.png', width: 512, height: 512, source: { type: 'generated' } },
      { id: 'avatar-spaces-muse-left', kind: 'avatar', path: 'assets/avatars/muse-left.png', width: 512, height: 512, source: { type: 'generated' } },
      { id: 'avatar-spaces-muse-right', kind: 'avatar', path: 'assets/avatars/muse-right.png', width: 512, height: 512, source: { type: 'generated' } },
    );

    const photosOn = render({ project, animate: false, state: 'hikes-added' });
    expect(photosOn.querySelector('[data-space-nav-avatar] img')?.getAttribute('src')).toBe('/assets/avatars/muse-left.png');
    expect(photosOn.querySelectorAll('[data-girls-member-badge="photo"]')).toHaveLength(4);
    expect(photosOn.querySelectorAll('[data-girls-member-badge="initial"]')).toHaveLength(2);

    const photosOff = render({ project, animate: false, state: 'hikes-added', showHumanPhotos: false });
    expect(photosOff.querySelector('[data-space-nav-avatar] img')?.getAttribute('src')).toBe('/assets/avatars/muse-left.png');
    expect(photosOff.querySelectorAll('[data-girls-member-badge="photo"]')).toHaveLength(0);
    expect(photosOff.querySelectorAll('[data-girls-member-badge="initial"]')).toHaveLength(6);
  });
});
