import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { SKI_COPY } from './copy';
import { SkiWeekendSpace, type SkiWeekendSpaceProps } from './SkiWeekendSpace';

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

function render(overrides: Partial<SkiWeekendSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('ski dom');
  const props: SkiWeekendSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'payoff-phone',
    ...overrides,
  };
  act(() => root.render(<SkiWeekendSpace {...props} />));
  return container.querySelector('[data-space-screen="ski-weekend"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-ski="${name}"]`);
const c = SKI_COPY;
const plan = (text: string) => text.replace(/\n/g, '');

describe('SkiWeekendSpace', () => {
  it('renders the Figma Before state: three lodging options and an empty itinerary', () => {
    const screen = render({ animate: false, state: 'before' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(part(screen, 'lodging')?.style.height).toBe('280px');
    expect(part(screen, 'lodging-options')?.textContent).toBe(
      c.lodgingTitle + c.optionsCount + c.option1Name + c.option1Type + c.option1Price + c.option2Name + c.option2Type + c.option2Price + c.option3Name + c.option3Type + c.option3Price + c.nightTotals,
    );
    expect(part(screen, 'lodging-booked')).toBeNull();
    expect(part(screen, 'lodging-status')).toBeNull();
    expect(part(screen, 'day1')?.textContent).toBe(c.day1 + c.dayEmpty);
    expect(part(screen, 'day3')?.textContent).toBe(c.day3 + c.dayEmpty);
    expect(part(screen, 'item1')?.style.background).toBe('');
  });

  it('renders the Figma Booked state: Pine Hollow booked at $412 each and a filled itinerary', () => {
    const screen = render({ animate: false, state: 'booked' });
    expect(part(screen, 'lodging')?.style.height).toBe('280px');
    expect(part(screen, 'lodging-options')).toBeNull();
    expect(part(screen, 'lodging-booked')?.textContent).toBe(c.bookedName + c.bookedTotal + c.bookedEach + c.location + c.confirmation);
    expect(part(screen, 'lodging-status')?.textContent).toBe(c.booked + c.countdown);
    expect(part(screen, 'day1')?.textContent).toBe(c.day1 + c.day1Plan);
    expect(part(screen, 'day2')?.querySelectorAll('p').length).toBe(3);
    expect(part(screen, 'day2')?.textContent).toBe(c.day2 + plan(c.day2Plan));
    expect(part(screen, 'day3')?.textContent).toBe(c.day3 + plan(c.day3Plan));
    expect(part(screen, 'item1')?.style.background).toBe('');
  });

  it('renders the Figma Packing state: Goggles checked off by its owner', () => {
    const screen = render({ animate: false, state: 'packing' });
    const item = part(screen, 'item1')!;
    expect(item.style.background).toMatch(/^(#eef5ff|rgb\(238, 245, 255\))$/);
    expect(item.textContent).toBe(c.item1 + c.memberA);
    const owner = item.lastElementChild?.firstElementChild as HTMLElement;
    expect(owner.style.left).toBe('0px');
    expect(item.querySelectorAll('svg').length).toBe(1);
    expect(part(screen, 'item2')?.querySelectorAll('svg').length).toBe(0);
  });

  it('animates Before → Booked → Packing on the space clock', () => {
    expect(part(render({ frame: 0 }), 'lodging-options')).not.toBeNull();
    const options = render({ frame: 9 });
    expect(part(options, 'lodging-options')?.style.opacity).not.toBe('');
    expect(part(options, 'lodging-booked')).toBeNull();
    const details = render({ frame: 18 });
    expect(part(details, 'lodging-options')).toBeNull();
    expect(part(details, 'lodging-booked')?.style.opacity).not.toBe('');
    const booked = render({ frame: 39 });
    expect(part(booked, 'lodging-booked')?.style.opacity).toBe('');
    expect(part(booked, 'day3')?.textContent).toBe(c.day3 + plan(c.day3Plan));
    expect(part(booked, 'item1')?.style.background).toBe('');
    expect(part(render({ frame: 80 }), 'item1')?.style.background).toMatch(/^(#eef5ff|rgb\(238, 245, 255\))$/);
  });

  it('takes its copy from space:<beatId>:<key> overrides', () => {
    const project = createEmptyProject('ski copy');
    const strings = project.locales[project.defaultLocale].strings;
    strings[spaceStringKey('payoff-phone', 'memberA')] = 'M';
    strings[spaceStringKey('payoff-phone', 'day3Plan')] = 'Brunch';
    const screen = render({ project, animate: false, state: 'packing' });
    expect(part(screen, 'item1')?.textContent).toBe(c.item1 + 'M');
    expect(part(screen, 'day3')?.textContent).toBe(c.day3 + 'Brunch');
    expect(part(screen, 'day3')?.querySelectorAll('p').length).toBe(2);
  });

  it('is the space SharedSpace renders for space: ski-weekend', () => {
    const project = createEmptyProject('ski shared');
    act(() =>
      root.render(
        <SharedSpace frame={90} fps={24} locale={project.defaultLocale} project={project} assetUrl={(p) => p} showPlaceholderLabel space="ski-weekend" />,
      ),
    );
    expect(container.querySelector('[data-space-screen="ski-weekend"]')).not.toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
