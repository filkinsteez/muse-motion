import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import type { SpaceFlowCue } from '../../../engine/schema';
import { SharedSpace } from '../SharedSpace';
import { FigmaSkiTripCollaboratorsSpace, type FigmaSkiTripCollaboratorsSpaceProps } from './FigmaSkiTripCollaboratorsSpace';
import { COLLABORATOR_STEP_DEFAULTS as D } from './timeline';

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

function render(overrides: Partial<FigmaSkiTripCollaboratorsSpaceProps> = {}): HTMLElement {
  const project = createEmptyProject('ski trip collaborators dom');
  const props: FigmaSkiTripCollaboratorsSpaceProps = {
    frame: 0,
    fps: 24,
    locale: project.defaultLocale,
    project,
    assetUrl: (p) => '/' + p,
    showPlaceholderLabel: true,
    ...overrides,
  };
  act(() => root.render(<FigmaSkiTripCollaboratorsSpace {...props} />));
  return container.querySelector('[data-space-screen="figma-ski-trip-collaborators"]') as HTMLElement;
}

const sheet = (screen: HTMLElement, name: string) => screen.querySelector<HTMLElement>(`[data-collab-sheet="${name}"]`);
const settled = (step: keyof typeof D) => D[step].atFrame + 4 + D[step].durationFrames;

describe('FigmaSkiTripCollaboratorsSpace', () => {
  it('uses live localised text for the landscape and every sheet', () => {
    const at = (frame: number) => render({ locale: 'ja-JP', frame });
    const home = at(0);
    expect(home.querySelector('img[src$="ski-landscape.png"]')).not.toBeNull();
    expect(home.textContent).toContain('週末スキー旅行');
    expect(sheet(at(settled('more')), 'action')?.textContent).toContain('共同編集者を招待');
    expect(sheet(at(settled('picker')), 'picker')?.textContent).toContain('リンクで招待');
    expect(at(settled('permissions')).textContent).toContain('コードの編集可');
    expect(sheet(at(settled('done')), 'collaborators')?.textContent).toContain('編集可');
  });

  it('walks Figma 170:1800 → 59:25760 one tap at a time', () => {
    const home = render({ frame: 0 });
    expect(home.style.width).toBe('393px');
    expect(sheet(home, 'action')).toBeNull();

    const actions = render({ frame: settled('more') });
    expect(sheet(actions, 'action')?.textContent).toContain('Invite collaborators');
    expect(sheet(actions, 'action')?.textContent).toContain('Delete');
    expect(sheet(actions, 'action')?.style.transform).toBe('');

    const explainer = render({ frame: settled('invite') });
    expect(explainer.querySelector('[data-collab-list]')).toBeNull();
    expect(sheet(explainer, 'action')?.textContent).toContain('Invite collaborators to view and use this space with you.');

    const picker = render({ frame: settled('picker') });
    expect(sheet(picker, 'action')).toBeNull();
    expect(sheet(picker, 'picker')?.textContent).toContain('Collaborators');
    expect(picker.querySelector('[data-collab-person]')?.getAttribute('data-collab-person')).toBe('Jay Lovren');
    expect(picker.querySelector('[data-collab-chip]')).toBeNull();
    expect(picker.querySelector<HTMLElement>('[data-collab-invite]')?.style.opacity).toBe('0.5');

    const picked = render({ frame: settled('select') });
    expect(picked.querySelector('[data-collab-chip]')?.textContent).toBe('Jay Lovren');
    expect(picked.querySelector<HTMLElement>('[data-collab-invite]')?.style.opacity).toBe('1');
    const jay = picked.querySelector<HTMLElement>('[data-collab-person="Jay Lovren"]');
    expect(jay?.style.transform).toBe('translate(0.000px, 91.000px)');
    expect(jay?.querySelector('img[src$="/check.svg"]')).not.toBeNull();

    const collaborators = render({ frame: settled('send') });
    expect(sheet(collaborators, 'picker')).toBeNull();
    expect(sheet(collaborators, 'collaborators')?.textContent).toContain('2 Collaborators');
    expect(sheet(collaborators, 'collaborators')?.textContent).toContain('Can view');

    const menu = render({ frame: settled('permissions') });
    expect(menu.querySelector('[data-collab-menu]')?.textContent).toContain('Can edit code');

    const done = render({ frame: D.done.atFrame + D.done.durationFrames });
    expect(done.querySelector('[data-collab-menu]')).toBeNull();
    expect(sheet(done, 'collaborators')?.textContent).toContain('Can edit');
    expect(sheet(done, 'collaborators')?.textContent).not.toContain('Can view');
    expect(done.querySelectorAll('mask').length).toBe(0);
  });

  it('crossfades the permissions check in place instead of sliding it down the menu', () => {
    const check = (screen: HTMLElement, name: string) => screen.querySelector<SVGSVGElement>(`[data-collab-check="${name}"]`);
    const start = D.edit.atFrame + 4;
    const before = render({ frame: start });
    const viewTop = check(before, 'view')!.style.top;
    expect(check(before, 'edit')).toBeNull();
    expect(check(before, 'view')!.style.opacity).toBe('');

    let overlapped = false;
    for (let f = start + 1; f < start + D.edit.durationFrames; f++) {
      const screen = render({ frame: f });
      const view = check(screen, 'view');
      const edit = check(screen, 'edit')!;
      expect(edit).not.toBeNull();
      expect(parseFloat(edit.style.top) - parseFloat(viewTop)).toBe(76);
      if (!view) continue;
      overlapped = true;
      expect(view.style.top).toBe(viewTop);
      expect(Number(view.style.opacity) + Number(edit.style.opacity)).toBeCloseTo(1, 6);
      for (const el of [view, edit]) {
        const scale = Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1]);
        expect(scale).toBeGreaterThanOrEqual(0.85);
        expect(scale).toBeLessThan(1);
      }
    }
    expect(overlapped).toBe(true);

    const after = render({ frame: settled('edit') });
    expect(check(after, 'view')).toBeNull();
    expect(check(after, 'edit')!.style.opacity).toBe('');
    expect(check(after, 'edit')!.style.transform).toBe('');
  });

  it('follows retimed flow cues from project data', () => {
    const flow: SpaceFlowCue[] = [{ id: 'more', atFrame: 100 }];
    expect(sheet(render({ frame: settled('more'), flow }), 'action')).toBeNull();
    expect(sheet(render({ frame: 100 + 4 + D.more.durationFrames, flow }), 'action')).not.toBeNull();
  });

  it('shows the finished Figma 59:25760 state when animate is off', () => {
    const still = render({ frame: 0, animate: false });
    expect(sheet(still, 'collaborators')?.textContent).toContain('Can edit');
    expect(still.querySelector('[data-collab-menu]')).toBeNull();
  });

  it('registers in SharedSpace as an approved space and passes the flow through', () => {
    const project = createEmptyProject('ski trip shared');
    act(() =>
      root.render(
        <SharedSpace
          frame={settled('more')}
          fps={24}
          locale={project.defaultLocale}
          project={project}
          assetUrl={(p) => '/' + p}
          showPlaceholderLabel
          space="figma-ski-trip-collaborators"
          flow={[{ id: 'more', atFrame: 200 }]}
        />,
      ),
    );
    const screen = container.querySelector('[data-space-screen="figma-ski-trip-collaborators"]') as HTMLElement;
    expect(screen).not.toBeNull();
    expect(sheet(screen, 'action')).toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
