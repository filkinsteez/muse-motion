import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaFamilyGrocerySpace, type FigmaFamilyGrocerySpaceProps } from './FigmaFamilyGrocerySpace';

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

function render(overrides: Partial<FigmaFamilyGrocerySpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma family grocery dom');
  const props: FigmaFamilyGrocerySpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-family-shopping',
    ...overrides,
  };
  act(() => root.render(<FigmaFamilyGrocerySpace {...props} />));
  return container.querySelector('[data-space-screen="figma-family-grocery"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-grocery="${name}"]`);
const opacity = (screen: HTMLElement, name: string) => Number(part(screen, name)?.style.opacity);

describe('FigmaFamilyGrocerySpace', () => {
  it('translates section titles, names, quantities and notes on the finished overlay', () => {
    const screen = render({ locale: 'pt-BR', animate: false });
    expect(screen.textContent).toContain('Compras da família');
    expect(screen.textContent).toContain('Tomates-cereja');
    expect(screen.textContent).toContain('× 1 caixa');
    expect(screen.textContent).toContain('para a lancheira da Maya');
    expect(screen.textContent).not.toContain('Cherry tomatoes');
  });

  it('fits the 402x874 Figma canvas into the 393x852 screen and starts blank behind its chrome', () => {
    const before = render({ frame: -1 });
    expect(before.style.width).toBe('393px');
    expect(before.style.height).toBe('852px');
    const canvas = before.querySelector<HTMLElement>('[data-motion-mock-canvas]')!;
    expect(canvas.style.width).toBe('402px');
    expect(canvas.style.height).toBe('874px');
    expect(canvas.style.transform).toBe('translate(0px, -1.2164px) scale(0.977612)');
    expect(before.querySelector('[data-motion-mock="status-bar"]')?.textContent).toContain('11:33');
    expect(before.querySelector('[data-motion-mock="tab-bar"]')).not.toBeNull();
    for (const name of ['add', 'family-card', 'produce-list', 'avocados', 'bakery-list', 'dairy-heading', 'avocados-owner']) {
      expect(opacity(before, name)).toBe(0);
    }
  });

  it('cascades the list, fills the cart bar to 3 of 19, then settles each owner badge in turn', () => {
    const early = render({ frame: 18 });
    expect(opacity(early, 'family-card')).toBeGreaterThan(0.5);
    expect(opacity(early, 'avocados')).toBeGreaterThan(0);
    expect(opacity(early, 'avocados')).toBeLessThan(1);
    expect(opacity(early, 'cherryTomatoes')).toBe(0);
    const earlyFill = parseFloat(part(early, 'cart-fill')!.style.width);
    expect(earlyFill).toBeGreaterThan(0);
    expect(earlyFill).toBeLessThan(10);

    const built = render({ frame: 39 });
    for (const name of ['produce-list', 'cherryTomatoes', 'bakery-list', 'chip-leo']) {
      expect(opacity(built, name)).toBe(1);
    }
    expect(opacity(built, 'bagels')).toBeGreaterThan(0.99);
    expect(opacity(built, 'dairy-heading')).toBeGreaterThan(0.9);
    expect(part(built, 'cart-fill')!.style.width).toBe('53.116px');
    expect(opacity(built, 'avocados-owner')).toBe(0);

    const assigning = render({ frame: 48 });
    expect(opacity(assigning, 'avocados-owner')).toBeGreaterThan(opacity(assigning, 'lemons-owner'));
    expect(opacity(assigning, 'lemons-owner')).toBeGreaterThan(opacity(assigning, 'cherryTomatoes-owner'));
    expect(opacity(assigning, 'sourdough-owner')).toBe(0);
    expect(part(assigning, 'lemons-owner')!.style.transform).toMatch(/^scale\(0\.\d+\)$/);

    const end = render({ frame: spaceBuildEndFrame('figma-family-grocery', 24) });
    for (const name of ['avocados-owner', 'lemons-owner', 'cherryTomatoes-owner', 'sourdough-owner', 'bagels-owner']) {
      expect(opacity(end, name)).toBe(1);
      expect(part(end, name)!.style.transform).toBe('');
    }
    expect(end.querySelectorAll('mask').length).toBe(0);
  });

  it('shows the finished Figma frame on every frame when animate is false', () => {
    const still = render({ frame: 0, animate: false });
    expect(opacity(still, 'bagels-owner')).toBe(1);
    expect(part(still, 'cart-fill')!.style.width).toBe('53.116px');
    expect(still.textContent).toContain('Family Grocery List');
    expect(still.textContent).toContain('3 of 19 in the cart');
    expect(part(still, 'cherryTomatoes')?.textContent).toContain("for Maya's lunchbox");
    expect(part(still, 'dairy-heading')?.textContent).toBe('Dairy & Eggs4 items');
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('grocery shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={80}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-family-shopping"
          space="figma-family-grocery"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-family-grocery"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.textContent).toContain('Sourdough loaf');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
