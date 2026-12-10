import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../../engine/defaults';
import type { Project } from '../../../engine/schema';
import { SharedSpace } from '../SharedSpace';
import { spaceStandInReason } from '../spaces';
import { spaceStringKey } from '../strings';
import { MUSE_NETWORK_COPY } from './copy';
import { MuseNetworkSpace, type MuseNetworkSpaceProps } from './MuseNetworkSpace';
import { museNetworkEndFrame } from './timeline';
import { MN_ASSETS } from './tokens';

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

const baseProject = createEmptyProject('muse network dom');

function render(overrides: Partial<MuseNetworkSpaceProps> = {}): HTMLElement {
  const props: MuseNetworkSpaceProps = {
    frame: museNetworkEndFrame(24),
    fps: 24,
    locale: baseProject.defaultLocale,
    project: baseProject,
    assetUrl: (path) => '/' + encodeURI(path),
    showPlaceholderLabel: true,
    beatId: 'end-card',
    ...overrides,
  };
  act(() => root.render(<MuseNetworkSpace {...props} />));
  return container.querySelector('[data-space-screen="muse-network"]') as HTMLElement;
}

describe('MuseNetworkSpace', () => {
  it('backs every static asset in MN_ASSETS with a non-empty local file and zero temporary Figma URLs', () => {
    const repoRoot = resolve(import.meta.dirname, '../../../..');
    for (const relPath of Object.values(MN_ASSETS)) {
      expect(relPath).toMatch(/^assets\/figma\/muse-network\//);
      const abs = resolve(repoRoot, relPath);
      expect(existsSync(abs), `missing local asset: ${relPath}`).toBe(true);
      expect(statSync(abs).size, `empty local asset: ${relPath}`).toBeGreaterThan(0);
    }

    const screen = render({ animate: false, state: 'connected' });
    const imgs = Array.from(screen.querySelectorAll('img'));
    expect(imgs.length).toBeGreaterThan(10);
    for (const img of imgs) {
      const src = img.getAttribute('src') ?? '';
      expect(src).not.toContain('figma.com');
      expect(src).toMatch(/^\/assets\/figma\/muse-network\//);
    }
  });

  it('renders the 393x852 Figma 41:840 hero region with WebkitFontSmoothing auto and 2D-only transforms', () => {
    const screen = render({ animate: false, state: 'connected' });
    expect(screen.style.width).toBe('393px');
    expect(screen.style.height).toBe('852px');
    expect((screen.style as CSSStyleDeclaration & { WebkitFontSmoothing?: string }).WebkitFontSmoothing).toBe('auto');

    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.botName);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.title);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.badge);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.connect);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.connection1);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.connection2);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.connection3);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.activityTitle);
    expect(screen.textContent).toContain(MUSE_NETWORK_COPY.requestName);

    // Ensure no 3D transforms sneak into the live Phone3D screen DOM
    const html = screen.outerHTML;
    expect(html).not.toMatch(/translate3d|translateZ|perspective\(/);
  });

  it('renders crisp flat white bordered nav circle buttons and a pill-free Jolly label per updated Figma 41:840', () => {
    const screen = render({ animate: false, state: 'connected' });

    for (const id of ['nav-leading', 'nav-trailing']) {
      const btn = screen.querySelector(`[data-mn="${id}"]`) as HTMLElement;
      expect(btn).not.toBeNull();
      expect(btn.style.width).toBe('46px');
      expect(btn.style.height).toBe('46px');
      expect(btn.style.background).toBe('rgb(255, 255, 255)');
      expect(btn.style.borderWidth).toBe('1px');
      expect(btn.style.borderStyle).toBe('solid');
      expect(btn.style.boxShadow).toBe('');
    }

    const status = screen.querySelector('[data-mn="header-status"]') as HTMLElement;
    expect(status).not.toBeNull();
    expect(status.style.background).toBe('');
    expect(status.style.boxShadow).toBe('');
    expect(status.querySelectorAll('div').length).toBe(0);
    expect(status.textContent).toBe(MUSE_NETWORK_COPY.botName);
  });

  it('uses the project own-Muse avatar in the top Jolly header when available and falls back to the Figma Jolly avatar', () => {
    const fallback = render();
    const fallbackAvatar = fallback.querySelector('[data-mn="header-avatar"]') as HTMLElement;
    expect(fallbackAvatar.dataset.mnAvatarSource).toBe('figma');
    expect(fallbackAvatar.querySelector('img')?.getAttribute('src')).toBe(`/${MN_ASSETS.museJolly}`);

    const withOwnMuse: Project = {
      ...baseProject,
      assets: [
        {
          id: 'avatar-own',
          kind: 'avatar',
          path: 'assets/avatars/date-night-left.png',
          width: 512,
          height: 512,
          source: { type: 'generated' },
        },
      ],
      participants: [
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: "Sara's Muse",
          ownerLabel: "Sara's Muse",
          isOwnMuse: true,
          avatar: 'avatar-own',
          color: { bubbleFill: '#DCEBFF', bubbleText: '#0F1E33', label: '#1E4B8F' },
          sceneAnchors: {},
        },
      ],
    };

    const custom = render({ project: withOwnMuse });
    const customAvatar = custom.querySelector('[data-mn="header-avatar"]') as HTMLElement;
    expect(customAvatar.dataset.mnAvatarSource).toBe('project');
    expect(customAvatar.querySelector('img')?.getAttribute('src')).toBe('/assets/avatars/date-night-left.png');
  });

  it('keeps header/title/humans visible before clock starts and pops in the three tilted Muse pairings over the timeline', () => {
    const before = render({ frame: -12 });
    expect(before.textContent).toContain(MUSE_NETWORK_COPY.title);
    expect(before.textContent).toContain(MUSE_NETWORK_COPY.connection1);
    expect(before.querySelector('[data-mn="pair-1-muse"]')).toBeNull();
    expect(before.querySelector('[data-mn="pair-2-muse"]')).toBeNull();
    expect(before.querySelector('[data-mn="pair-3-muse"]')).toBeNull();

    const mid = render({ frame: 8 });
    expect(mid.querySelector('[data-mn="pair-1-muse"]')).not.toBeNull();
    expect(mid.querySelector('[data-mn="pair-2-muse"]')).not.toBeNull();
    expect(mid.querySelector('[data-mn="pair-3-muse"]')).toBeNull();

    const end = render({ frame: museNetworkEndFrame(24) });
    expect(end.querySelector('[data-mn="pair-1-muse"]')).not.toBeNull();
    expect(end.querySelector('[data-mn="pair-2-muse"]')).not.toBeNull();
    expect(end.querySelector('[data-mn="pair-3-muse"]')).not.toBeNull();
    expect(end.querySelector('[data-mn="activity-request"]')).not.toBeNull();
  });

  it('localizes copy via space:<beatId>:<key> and wires through SharedSpace as an approved space', () => {
    expect(spaceStandInReason({ space: 'muse-network' })).toBeNull();

    const localized = createEmptyProject('muse network localized');
    localized.locales[localized.defaultLocale].strings[spaceStringKey('end-card', 'title')] = 'Muse ネットワーク';
    const screen = render({ project: localized });
    expect(screen.textContent).toContain('Muse ネットワーク');

    act(() =>
      root.render(
        <SharedSpace
          frame={museNetworkEndFrame(24)}
          fps={24}
          locale={baseProject.defaultLocale}
          project={baseProject}
          assetUrl={(p) => '/' + encodeURI(p)}
          showPlaceholderLabel={true}
          beatId="end-card"
          space="muse-network"
        />,
      ),
    );
    expect(container.querySelector('[data-space-screen="muse-network"]')).not.toBeNull();
    expect(container.querySelector('[data-space-placeholder]')).toBeNull();
  });
});
