import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { spaceBuildEndFrame } from '../animation';
import { SharedSpace } from '../SharedSpace';
import { FigmaDecemberInvoicesSpace, type FigmaDecemberInvoicesSpaceProps } from './FigmaDecemberInvoicesSpace';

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

function render(overrides: Partial<FigmaDecemberInvoicesSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('figma december invoices dom');
  const props: FigmaDecemberInvoicesSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    beatId: 'overlay-business-invoices',
    ...overrides,
  };
  act(() => root.render(<FigmaDecemberInvoicesSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-december-invoices"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-figma-invoices="${name}"]`);

describe('FigmaDecemberInvoicesSpace', () => {
  it('sweeps the 64% donut ring during entrance, then presses CTA and morphs overdue rows to Reminder sent', () => {
    const f9 = render({ frame: 9 });
    expect(f9.style.width).toBe('393px');
    expect(f9.style.height).toBe('852px');
    expect(part(f9, 'donut-pct')?.textContent).toBe('0%');

    const sweeping = render({ frame: 16 });
    const midPct = Number(part(sweeping, 'donut-pct')?.textContent?.replace('%', ''));
    expect(midPct).toBeGreaterThan(0);
    expect(midPct).toBeLessThan(64);

    const ready = render({ frame: 50 });
    expect(part(ready, 'donut-pct')?.textContent).toBe('64%');
    expect(part(ready, 'count-before')?.textContent).toBe('2 overdue');
    expect(part(ready, 'cta-before')?.textContent).toBe('Send 2 reminders');
    expect(part(ready, 'row1-status-before')?.textContent).toBe('Overdue 12 days');
    expect(part(ready, 'footer-before')?.textContent).toContain('Lena approves');

    const pressing = render({ frame: 71 });
    expect(part(pressing, 'cta')?.style.transform).toContain('scale(');

    const end = render({ frame: spaceBuildEndFrame('figma-december-invoices', 24) });
    expect(part(end, 'donut-pct')?.textContent).toBe('64%');
    expect(part(end, 'count-after')?.textContent).toBe('2 sent · Just now');
    expect(part(end, 'cta-after')?.textContent).toContain('2 reminders sent');
    expect(part(end, 'cta-after')?.querySelectorAll('svg').length).toBe(1);
    expect(part(end, 'row1-status-after')?.textContent).toBe('Reminder sent');
    expect(part(end, 'row4-status-after')?.textContent).toBe('Reminder sent');
    expect(part(end, 'footer-after')?.textContent).toContain('Lena approved');
    expect(end.querySelectorAll('mask').length).toBe(0);
  });

  it('registers cleanly in SharedSpace as an approved space with no placeholder pill', () => {
    const project = createEmptyProject('invoices shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={100}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          beatId="overlay-business-invoices"
          space="figma-december-invoices"
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-december-invoices"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(screen.textContent).toContain('December invoices');
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
