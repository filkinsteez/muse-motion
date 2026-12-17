import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaQ4CampaignSpace, type FigmaQ4CampaignSpaceProps } from './FigmaQ4CampaignSpace';
import { revenueLinePath } from './revenueSeries';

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

function render(overrides: Partial<FigmaQ4CampaignSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma q4 campaign dom');
  const props: FigmaQ4CampaignSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-business-invoices',
    ...overrides,
  };
  act(() => root.render(<FigmaQ4CampaignSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-q4-campaign"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-campaign="${name}"]`);
const opacity = (screen: HTMLElement, name: string) => Number(part(screen, name)?.style.opacity);
const thumbX = (screen: HTMLElement) => {
  const m = part(screen, 'range-thumb')!.style.transform.match(/translateX\(([\d.]+)px\)/);
  return m ? Number(m[1]) : 0;
};
// The lime labels ride inside the thumb, counter-shifted so they stay aligned with the base labels.
const thumbLabelShift = (screen: HTMLElement) => {
  const m = (part(screen, 'range-thumb')!.firstElementChild as HTMLElement).style.transform.match(/translateX\((-?[\d.]+)px\)/);
  return m ? Number(m[1]) : 0;
};
const labelColors = (el: Element) => [...el.querySelectorAll('p')].map((p) => (p as HTMLElement).style.color);

describe('FigmaQ4CampaignSpace', () => {
  it('builds the heading, range control and revenue card with the chart grid waiting empty on 7 days', () => {
    const before = render({ frame: -1 });
    expect(before.style.width).toBe('393px');
    expect(before.style.height).toBe('852px');
    for (const name of ['heading', 'range', 'revenue-card', 'roas', 'the-read']) expect(opacity(before, name)).toBe(0);
    expect(thumbX(before)).toBe(0);
    expect(part(before, 'revenue-series')!.querySelectorAll('path')).toHaveLength(0);

    const built = render({ frame: 35 });
    for (const name of ['heading', 'range', 'revenue-card', 'revenue-header', 'cost-per-order']) {
      expect(opacity(built, name)).toBe(1);
    }
    expect(opacity(built, 'the-read')).toBeGreaterThan(0.85);
    expect(thumbX(built)).toBe(0);
    const thumb = part(built, 'range-thumb')!;
    expect(labelColors(thumb)).toEqual(Array(3).fill('rgb(201, 237, 109)'));
    expect(labelColors(part(built, 'range')!).filter((c) => c === 'rgb(82, 97, 77)')).toHaveLength(3);
    expect(part(built, 'revenue-series')!.querySelectorAll('path')).toHaveLength(0);
  });

  it('glides the range thumb to 30 days, then draws the revenue line with its area following the pen', () => {
    const sliding = render({ frame: 43 });
    expect(thumbX(sliding)).toBeGreaterThan(60);
    expect(thumbX(sliding)).toBeLessThan(240);
    expect(thumbLabelShift(sliding)).toBeCloseTo(-thumbX(sliding), 3);
    expect(part(sliding, 'revenue-line')).toBeNull();

    const drawing = render({ frame: 58 });
    expect(thumbX(drawing)).toBe(240);
    const line = part(drawing, 'revenue-line')!.getAttribute('d')!;
    const area = part(drawing, 'revenue-area')!.style.clipPath;
    expect(line).not.toBe(revenueLinePath(1));
    expect(area).toBe(`path("${line}V124.082H1.15008Z")`);

    const end = render({ frame: spaceBuildEndFrame('figma-q4-campaign', 24) });
    expect(part(end, 'revenue-line')!.getAttribute('d')).toBe(revenueLinePath(1));
    expect(thumbX(end)).toBe(240);
    expect(thumbLabelShift(end)).toBe(-240);
    expect(part(end, 'revenue-area')!.style.background).toContain('linear-gradient');
    expect(part(end, 'revenue-area')!.style.clipPath).toBe(`path("${revenueLinePath(1)}V124.082H1.15008Z")`);
    expect(end.querySelectorAll('mask, clipPath').length).toBe(0);
  });

  it('shows the finished Figma frame when animate is false', () => {
    const still = render({ frame: 0, animate: false });
    expect(thumbX(still)).toBe(240);
    expect(part(still, 'revenue-line')!.getAttribute('d')).toBe(revenueLinePath(1));
    expect(still.textContent).toContain('Q4 Campaign Performance');
    expect(part(still, 'revenue-header')!.textContent).toContain('$23,195');
    expect(part(still, 'cost-per-order')!.textContent).toBe('COST PER ORDER$13.497.1%');
    expect(part(still, 'the-read')!.textContent).toBe('THE READHoliday Gift Guide is earning a 5.0x return. It has budget headroom.');
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('campaign shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={80}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-business-invoices"
          space="figma-q4-campaign"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-q4-campaign"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.querySelector('[data-space-nav-avatar]')).toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
