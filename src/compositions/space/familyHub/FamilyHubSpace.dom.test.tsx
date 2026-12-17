import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { FAMILY_HUB_COPY } from './copy';
import { FamilyHubSpace, type FamilyHubSpaceProps } from './FamilyHubSpace';
import { familyHubEndFrame } from './timeline';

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

const project = createEmptyProject('family hub dom');

function render(overrides: Partial<FamilyHubSpaceProps> = {}): HTMLElement {
  const props: FamilyHubSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabel: true,
    beatId: 'payoff-phone',
    ...overrides,
  };
  act(() => root.render(<FamilyHubSpace {...props} />));
  return container.querySelector('[data-space-screen="familyHub"]') as HTMLElement;
}

const has = (screen: HTMLElement, part: string) => screen.querySelector(`[data-fh="${part}"]`) !== null;

describe('FamilyHubSpace', () => {
  it('renders the three Figma states as static variants', () => {
    const before = render({ animate: false, state: 'before' });
    expect(before.style.width).toBe('393px');
    expect(before.style.height).toBe('852px');
    expect(has(before, 'unassigned')).toBe(true);
    expect(has(before, 'assigned')).toBe(false);
    expect(before.textContent).toContain(FAMILY_HUB_COPY.activityBefore);
    expect(before.textContent).not.toContain(FAMILY_HUB_COPY.activityAfter);

    const after = render({ animate: false, state: 'after' });
    expect(has(after, 'assigned')).toBe(true);
    expect(has(after, 'unassigned')).toBe(false);
    expect(after.textContent).toContain(FAMILY_HUB_COPY.assigned);
    expect(after.textContent).toContain(FAMILY_HUB_COPY.activityAfter);
    expect(after.querySelector('[data-fh="heart"]')?.textContent).toBe('');

    const reaction = render({ animate: false, state: 'reaction' });
    expect(reaction.querySelector('[data-fh="heart"]')?.textContent).toBe(FAMILY_HUB_COPY.reactionCount);
  });

  it('animates from Before (before the clock) to Reaction (after the payoff)', () => {
    expect(has(render({ frame: -12 }), 'assigned')).toBe(false);
    const end = render({ frame: familyHubEndFrame(24) });
    expect(has(end, 'unassigned')).toBe(false);
    expect(end.querySelector('[data-fh="heart"]')?.textContent).toBe('1');
  });

  it('localizes copy through space:<beatId>:<key>', () => {
    const localized = createEmptyProject('family hub dom');
    localized.locales[localized.defaultLocale].strings[spaceStringKey('payoff-phone', 'title')] = 'Familien-Hub';
    const screen = render({ project: localized, locale: localized.defaultLocale });
    expect(screen.textContent).toContain('Familien-Hub');
    expect(screen.textContent).not.toContain(FAMILY_HUB_COPY.title);
  });

  it('labels placeholders only when given a reason', () => {
    expect(render().querySelector('[data-space-placeholder]')).toBeNull();
    expect(render({ placeholderReason: 'review copy' }).querySelector('[data-space-placeholder]')?.textContent).toBe('PLACEHOLDER — review copy');
  });

  it('is reachable through SharedSpace space="family-hub" while the default stays the Field Notebook', () => {
    const shared = { frame: 0, fps: 24, locale: project.defaultLocale, project, assetUrl: (p: string) => '/' + p, showPlaceholderLabel: false };
    act(() => root.render(<SharedSpace {...shared} space="family-hub" />));
    expect(container.querySelector('[data-space-screen="familyHub"]')).not.toBeNull();
    act(() => root.render(<SharedSpace {...shared} />));
    expect(container.querySelector('[data-space-screen="sharedSpace"]')).not.toBeNull();
  });

  it('keeps the pickup assignment slot and main content column at fixed heights across states (zero flex reflow wiggle)', () => {
    const before = render({ animate: false, state: 'before' });
    const beforeSlot = before.querySelector<HTMLElement>('[data-fh="assignment"]');
    const content = before.children[1] as HTMLElement;
    expect(beforeSlot?.style.height).toBe('64px');
    expect(content.style.height).toBe('738px');

    const mid = render({ frame: 14 });
    expect(mid.querySelector<HTMLElement>('[data-fh="assignment"]')?.style.height).toBe('64px');

    const after = render({ animate: false, state: 'after' });
    expect(after.querySelector<HTMLElement>('[data-fh="assignment"]')?.style.height).toBe('64px');
  });
});
