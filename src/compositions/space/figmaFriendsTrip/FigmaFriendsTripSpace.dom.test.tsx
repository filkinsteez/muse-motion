import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaFriendsTripSpace, type FigmaFriendsTripSpaceProps } from './FigmaFriendsTripSpace';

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

function render(overrides: Partial<FigmaFriendsTripSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma friends trip dom');
  const props: FigmaFriendsTripSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-friends-trip',
    ...overrides,
  };
  act(() => root.render(<FigmaFriendsTripSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-friends-trip"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-friends="${name}"]`);

describe('FigmaFriendsTripSpace', () => {
  it('staggers entrance cards cleanly and reveals "3 invitations sent" after f44 without any SVG masks', () => {
    const f0 = render({ frame: 0 });
    expect(f0.style.width).toBe('393px');
    expect(f0.style.height).toBe('852px');
    expect(Number(part(f0, 'cabin-card')?.style.opacity)).toBe(0);
    expect(Number(part(f0, 'invitations-banner')?.style.opacity)).toBe(0);

    const mid = render({ frame: 17 });
    expect(Number(part(mid, 'cabin-card')?.style.opacity)).toBe(1);
    expect(Number(part(mid, 'day1')?.style.opacity)).toBeGreaterThan(0);
    expect(Number(part(mid, 'day3')?.style.opacity)).toBe(0);
    expect(Number(part(mid, 'invitations-banner')?.style.opacity)).toBe(0);

    const built = render({ frame: 34 });
    expect(Number(part(built, 'packing-list')?.style.opacity)).toBe(1);
    expect(Number(part(built, 'invitations-banner')?.style.opacity)).toBe(0);

    const end = render({ frame: spaceBuildEndFrame('figma-friends-trip', 24) });
    expect(Number(part(end, 'invitations-banner')?.style.opacity)).toBe(1);
    expect(part(end, 'invitations-banner')?.textContent).toContain('3 invitations sent');
    expect(part(end, 'invitations-banner')?.textContent).toContain('Nicole, Katie & Sara');
    expect(end.querySelectorAll('mask').length).toBe(0);
  });

  it('keeps Beat 1 on the clean 161:1410 trip plan when showInvitations is false', () => {
    expect(spaceBuildEndFrame('figma-friends-trip', 24, { showInvitations: false })).toBe(32);
    const beat1 = render({ frame: 70, showInvitations: false });
    expect(Number(part(beat1, 'packing-list')?.style.opacity)).toBe(1);
    expect(Number(part(beat1, 'invitations-banner')?.style.opacity)).toBe(0);
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('friends shared');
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
          space="figma-friends-trip"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-friends-trip"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.textContent).toContain('Pine Hollow Cabin');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
