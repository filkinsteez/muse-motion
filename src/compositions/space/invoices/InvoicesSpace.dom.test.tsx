import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import { SharedSpace } from '../SharedSpace';
import { spaceStringKey } from '../strings';
import { INVOICES_COPY } from './copy';
import { InvoicesSpace, type InvoicesSpaceProps } from './InvoicesSpace';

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

function render(overrides: Partial<InvoicesSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('invoices dom');
  const props: InvoicesSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (path) => '/' + path,
    showPlaceholderLabel: true,
    beatId: 'payoff-phone',
    ...overrides,
  };
  act(() => root.render(<InvoicesSpace {...props} />));
  return container.querySelector('[data-space-screen="invoices"]') as HTMLElement;
}

const part = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-invoices="${name}"]`);

describe('InvoicesSpace', () => {
  it('renders the Figma Before state: reminders ready, Approve, overdue chips', () => {
    const screen = render({ animate: false, state: 'before' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect(part(screen, 'approval')?.style.height).toBe('113px');
    expect(part(screen, 'approval-before')?.textContent).toContain(INVOICES_COPY.remindersReady);
    expect(part(screen, 'approve')?.textContent).toBe(INVOICES_COPY.approve);
    expect(part(screen, 'approval-after')).toBeNull();
    expect(part(screen, 'row1')?.textContent).toContain(INVOICES_COPY.status1Before);
    expect(part(screen, 'row2')?.textContent).toBe(INVOICES_COPY.client2 + INVOICES_COPY.amount2 + INVOICES_COPY.status2Before + INVOICES_COPY.memberA);
    expect(part(screen, 'row4')?.textContent).toContain(INVOICES_COPY.status4Before);
  });

  it('renders the Figma After state: reminders sent and the flipped chips', () => {
    const screen = render({ animate: false, state: 'after' });
    expect(part(screen, 'approval')?.style.height).toBe('110px');
    expect(part(screen, 'approval-before')).toBeNull();
    expect(part(screen, 'approval-after')?.textContent).toBe(INVOICES_COPY.remindersSent + INVOICES_COPY.justNow);
    expect(part(screen, 'row1')?.textContent).toContain(INVOICES_COPY.status1After);
    expect(part(screen, 'row2')?.textContent).toContain(INVOICES_COPY.status2After + INVOICES_COPY.meta2After);
    expect(part(screen, 'row3')?.textContent).toContain(INVOICES_COPY.status3);
    expect(part(screen, 'row4')?.textContent).toContain(INVOICES_COPY.status4After);
  });

  it('animates from Before to After on the space clock', () => {
    expect(part(render({ frame: 0 }), 'row1')?.textContent).toContain(INVOICES_COPY.status1Before);
    expect(part(render({ frame: 34 }), 'row1')?.textContent).toContain(INVOICES_COPY.status1After);
    expect(part(render({ frame: 34 }), 'row4')?.textContent).toContain(INVOICES_COPY.status4Before);
    expect(part(render({ frame: 60 }), 'row4')?.textContent).toContain(INVOICES_COPY.status4After);
  });

  it('takes its copy from space:<beatId>:<key> overrides', () => {
    const project = createEmptyProject('invoices copy');
    project.locales[project.defaultLocale].strings[spaceStringKey('payoff-phone', 'memberA')] = 'R';
    const screen = render({ project, animate: false, state: 'after' });
    expect(part(screen, 'row2')?.textContent).toContain('R');
  });

  it('is the space SharedSpace renders for space: invoices', () => {
    const project = createEmptyProject('invoices shared');
    act(() =>
      root.render(
        <SharedSpace frame={60} fps={24} locale={project.defaultLocale} project={project} assetUrl={(p) => p} showPlaceholderLabel space="invoices" />,
      ),
    );
    expect(container.querySelector('[data-space-screen="invoices"]')).not.toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
