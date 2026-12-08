import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { safeParseProject } from '../../engine/schema';
import { buildEndFrame, buildSchedule } from './animation';
import { SharedSpace, SPACE_SCREEN, type SharedSpaceProps } from './SharedSpace';
import { spaceStandInReason } from './spaces';
import { spaceStringKey } from './strings';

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

function render(overrides: Partial<SharedSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('space dom');
  const props: SharedSpaceProps = {
    frame: 1000,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabel: true,
    beatId: 'payoff-phone',
    ...overrides,
  };
  act(() => root.render(<SharedSpace {...props} />));
  return container.querySelector('[data-space-screen]') as HTMLElement;
}

const visibility = (screen: HTMLElement) =>
  Object.fromEntries(
    Array.from(screen.querySelectorAll<HTMLElement>('[data-space-region]')).map((el) => [el.dataset.spaceRegion, el.style.visibility]),
  );

describe('SharedSpace', () => {
  it('renders the 393x852 Figma screen with every region revealed once the build is done', () => {
    const screen = render({ frame: buildEndFrame(24) });
    expect(SPACE_SCREEN).toEqual({ width: 393, height: 852 });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(Object.values(visibility(screen)).every((v) => v === 'visible')).toBe(true);
    expect(screen.querySelector('[data-space-nav]')).not.toBeNull();
  });

  it('starts empty and lands the newest card last', () => {
    expect(Object.values(visibility(render({ frame: -1 }))).every((v) => v === 'hidden')).toBe(true);
    const steps = buildSchedule(24);
    const beforeLast = render({ frame: steps.at(-1)!.start - 1 });
    const v = visibility(beforeLast);
    expect(v['card-r1-left']).toBe('hidden');
    expect(v['card-r1-right']).toBe('visible');
    expect(v.header).toBe('visible');
  });

  it('shows the finished frame at any clock when build is off', () => {
    expect(Object.values(visibility(render({ frame: -50, build: false }))).every((v) => v === 'visible')).toBe(true);
  });

  it('localizes labels through space:<beatId>:<key> and always labels the Field Notebook stand-in', () => {
    const project = createEmptyProject('space dom');
    project.locales[project.defaultLocale].strings[spaceStringKey('payoff-phone', 'more')] = 'Más opciones';
    const screen = render({ project, locale: project.defaultLocale });
    expect(screen.querySelector('[aria-label="Más opciones"]')).not.toBeNull();
    expect(screen.querySelector('[data-space-placeholder]')?.textContent).toBe('PLACEHOLDER — Field Notebook stand-in');
    const labeled = render({ placeholderReason: 'content does not match the pickup story' });
    expect(labeled.querySelector('[data-space-placeholder]')?.textContent).toBe(
      'PLACEHOLDER — content does not match the pickup story',
    );
    expect(render({ placeholderReason: 'x', showPlaceholderLabel: false }).querySelector('[data-space-placeholder]')).toBeNull();
    expect(render({ space: 'family-hub' }).querySelector('[data-space-placeholder]')).toBeNull();
  });

  it('flags only stand-in spaces as placeholder content', () => {
    expect(spaceStandInReason({})).toBe('Field Notebook stand-in');
    expect(spaceStandInReason({ space: 'field-notebook' })).toBe('Field Notebook stand-in');
    expect(spaceStandInReason({ space: 'family-hub' })).toBeNull();
    expect(spaceStandInReason({ space: 'family-hub', placeholderReason: 'review copy' })).toBe('review copy');
  });

  it('parses the optional space id on kind: space screen states', () => {
    const parse = (space: unknown) => {
      const entrance = { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' };
      const beat = { id: 'p', type: 'phone', durationFrames: 48, entrance, screen: [{ kind: 'space', atFrame: 0, space }] };
      return safeParseProject({ ...createEmptyProject('space schema'), beats: [beat] });
    };
    const parsed = parse('family-hub');
    const beat = parsed.ok ? parsed.project.beats[0] : undefined;
    expect(beat?.type === 'phone' ? beat.screen[0] : parsed).toMatchObject({ kind: 'space', template: 'sharedSpace', space: 'family-hub' });
    expect(parse(undefined).ok).toBe(true);
    expect(parse('plant-logger').ok).toBe(false);
  });
});
