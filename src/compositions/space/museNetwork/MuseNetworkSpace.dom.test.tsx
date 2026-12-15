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
import { MN_ASSETS, MN_MONOGRAM_TONES } from './tokens';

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

  it('defaults to avatarMode photo with zero monogram badges and intact Figma user photos', () => {
    const screen = render({ animate: false, state: 'connected' });
    expect(screen.dataset.mnAvatarMode).toBe('photo');
    expect(screen.querySelectorAll('[data-mn-monogram]').length).toBe(0);

    const imgSrcs = Array.from(screen.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '');
    expect(imgSrcs).toContain(`/${MN_ASSETS.userNicole}`);
    expect(imgSrcs).toContain(`/${MN_ASSETS.userKatie}`);
    expect(imgSrcs).toContain(`/${MN_ASSETS.userJosh}`);
    expect(imgSrcs).toContain(`/${MN_ASSETS.userSusan}`);
    expect(imgSrcs).toContain(`/${MN_ASSETS.userSara}`);
  });

  it('renders zero human photos in monogram mode, uses project Muse avatars with AVATAR_CROPS, and respects empty-string hides and soft space icon cards', () => {
    const empty = createEmptyProject('school pickup monogram');
    const schoolPickup: Project = {
      ...empty,
      assets: [
        {
          id: 'avatar-plush-cap',
          kind: 'avatar',
          path: 'assets/avatars/plush-cap.png',
          width: 512,
          height: 512,
          source: { type: 'generated' },
        },
        {
          id: 'avatar-plush-sunglasses',
          kind: 'avatar',
          path: 'assets/avatars/plush-sunglasses.png',
          width: 512,
          height: 512,
          source: { type: 'generated' },
        },
      ],
      participants: [
        {
          id: 'you',
          kind: 'user',
          displayName: 'Maya',
          ownerLabel: 'You',
          color: { bubbleFill: '#E9EAEB', bubbleText: '#111112', label: '#116B4B' },
          sceneAnchors: {},
        },
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Jollybot',
          ownerLabel: 'Your Muse',
          isOwnMuse: true,
          avatar: 'avatar-plush-cap',
          color: { bubbleFill: '#CFF5E4', bubbleText: '#0B2E22', label: '#116B4B' },
          sceneAnchors: {},
        },
        {
          id: 'muse-b',
          kind: 'agent',
          displayName: 'Nomos',
          ownerLabel: "Dan's Muse",
          avatar: 'avatar-plush-sunglasses',
          color: { bubbleFill: '#E8DCFF', bubbleText: '#231442', label: '#5D34B8' },
          sceneAnchors: {},
        },
      ],
    };

    const strings = schoolPickup.locales[schoolPickup.defaultLocale].strings;
    const set = (key: string, value: string) => {
      strings[spaceStringKey('intro-connect', key)] = value;
    };
    set('avatarMode', 'monogram');
    set('botName', 'Your Muse');
    set('connection1', 'Dan');
    set('connection2', 'Mom');
    set('connection3', '');
    set('requestName', 'Sam');
    set('requestBody', 'Sent you a connection request.');
    set('spaceName', 'Dan');
    set('spaceBody', 'Updated the shared family calendar.');
    set('spaceCardTitle', 'Family Pickup Hub');
    set('spaceCardKind', 'Space');
    set('spaceImageAsset', 'calendar');
    set('fileName', '');
    set('connectedName', 'Dan');
    set('jollyName', 'Your Muse');

    const screen = render({ project: schoolPickup, beatId: 'intro-connect', animate: false, state: 'connected' });
    expect(screen.dataset.mnAvatarMode).toBe('monogram');

    // Strictly ZERO photoreal human photos anywhere on screen
    const imgSrcs = Array.from(screen.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '');
    for (const src of imgSrcs) {
      expect(src).not.toMatch(/\/user-[^/]+\.(png|jpe?g)$/i);
    }
    expect(imgSrcs).not.toContain(`/${MN_ASSETS.spaceGarden}`);

    // Hidden connection3 & activity-file rows are omitted cleanly (no Coach Josh fallback)
    expect(screen.querySelector('[data-mn="pair-3"]')).toBeNull();
    expect(screen.querySelector('[data-mn="activity-file"]')).toBeNull();
    expect(screen.textContent).not.toContain('Coach Josh');

    // Circular monogram badges render with crisp initials and palette tones
    const pair1Badge = screen.querySelector('[data-mn="pair-1"] [data-mn-monogram]') as HTMLElement;
    expect(pair1Badge).not.toBeNull();
    expect(pair1Badge.dataset.mnMonogram).toBe('D');
    expect(pair1Badge.textContent).toBe('D');
    expect(pair1Badge.style.background).toBe('rgb(232, 220, 255)');
    expect((pair1Badge.firstElementChild as HTMLElement).style.color).toBe('rgb(78, 39, 166)');
    expect(MN_MONOGRAM_TONES.lavender).toEqual({ bg: '#E8DCFF', text: '#4E27A6' });

    const reqBadge = screen.querySelector('[data-mn="activity-request"] [data-mn-monogram]') as HTMLElement;
    expect(reqBadge.dataset.mnMonogram).toBe('S');
    expect(reqBadge.style.background).toBe('rgb(255, 235, 192)');

    // Connections strip and Activity Muse row use project agent avatars and honor AVATAR_CROPS
    const pair1Muse = screen.querySelector('[data-mn="pair-1-muse"]') as HTMLElement;
    expect(pair1Muse.dataset.mnAvatarSource).toBe('project');
    const pair1MuseImg = pair1Muse.querySelector('img') as HTMLImageElement;
    expect(pair1MuseImg.getAttribute('src')).toBe('/assets/avatars/plush-sunglasses.png');
    expect(pair1MuseImg.style.transform).toContain('scale(2.1)');

    const pair2Muse = screen.querySelector('[data-mn="pair-2-muse"]') as HTMLElement;
    expect(pair2Muse.dataset.mnAvatarSource).toBe('project');
    expect(pair2Muse.querySelector('img')?.getAttribute('src')).toBe('/assets/avatars/plush-cap.png');

    const jollyRow = screen.querySelector('[data-mn="activity-jolly"]') as HTMLElement;
    expect(jollyRow.querySelector('[data-mn-avatar-source="project"] img')?.getAttribute('src')).toBe(
      '/assets/avatars/plush-cap.png',
    );

    // Soft calendar icon card renders for spaceImageAsset='calendar'
    const spaceIcon = screen.querySelector('[data-mn="activity-space"] [data-mn-space-thumb="icon"]') as HTMLElement;
    expect(spaceIcon).not.toBeNull();
    expect(spaceIcon.dataset.mnSpaceIcon).toBe('calendar');

    // No 3D transforms introduced in monogram mode
    expect(screen.outerHTML).not.toMatch(/translate3d|translateZ|perspective\(/);
  });

  it('resolves spaceImageAsset from project assets and maps Maya/You, Ally, and Sam monogram palettes for Girls Mountain Weekend', () => {
    const empty = createEmptyProject('girls weekend monogram');
    const girlsWeekend: Project = {
      ...empty,
      assets: [
        {
          id: 'avatar-spaces-muse-left',
          kind: 'avatar',
          path: 'assets/avatars/spaces-muse-left.png',
          width: 512,
          height: 512,
          source: { type: 'generated' },
        },
        {
          id: 'avatar-spaces-muse-right',
          kind: 'avatar',
          path: 'assets/avatars/spaces-muse-right.png',
          width: 512,
          height: 512,
          source: { type: 'generated' },
        },
        {
          id: 'space-girls-cabin',
          kind: 'image',
          path: 'assets/figma/space/assets/girls-cabin.png',
          width: 640,
          height: 360,
          source: { type: 'generated' },
        },
      ],
      participants: [
        {
          id: 'you',
          kind: 'user',
          displayName: 'Maya',
          ownerLabel: 'Maya',
          color: { bubbleFill: '#E9EAEB', bubbleText: '#111112', label: '#336942' },
          sceneAnchors: {},
        },
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Your Muse',
          ownerLabel: 'Your Muse',
          isOwnMuse: true,
          avatar: 'avatar-spaces-muse-left',
          color: { bubbleFill: '#DCEBE0', bubbleText: '#193521', label: '#336942' },
          sceneAnchors: {},
        },
        {
          id: 'muse-b',
          kind: 'agent',
          displayName: 'Ally’s Muse',
          ownerLabel: 'Ally’s Muse',
          avatar: 'avatar-spaces-muse-right',
          color: { bubbleFill: '#F2DCE7', bubbleText: '#3E1128', label: '#8C2C5C' },
          sceneAnchors: {},
        },
      ],
    };

    const strings = girlsWeekend.locales[girlsWeekend.defaultLocale].strings;
    const set = (key: string, value: string) => {
      strings[spaceStringKey('intro-connect', key)] = value;
    };
    set('avatarMode', 'monogram');
    set('connection1', 'Ally');
    set('connection2', 'Sam');
    set('connection3', '');
    set('requestName', '');
    set('spaceName', 'Ally');
    set('spaceBody', 'Shared a space with you and Sam.');
    set('spaceCardTitle', 'Girls’ Mountain Weekend');
    set('spaceImageAsset', 'space-girls-cabin');
    set('fileName', '');
    set('connectedName', 'You');

    const screen = render({ project: girlsWeekend, beatId: 'intro-connect', animate: false, state: 'connected' });

    const imgSrcs = Array.from(screen.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '');
    for (const src of imgSrcs) {
      expect(src).not.toMatch(/\/user-[^/]+\.(png|jpe?g)$/i);
    }

    expect(screen.querySelector('[data-mn="activity-request"]')).toBeNull();

    const allyBadge = screen.querySelector('[data-mn="pair-1"] [data-mn-monogram]') as HTMLElement;
    expect(allyBadge.dataset.mnMonogram).toBe('A');
    expect(allyBadge.style.background).toBe('rgb(242, 220, 231)');

    const samBadge = screen.querySelector('[data-mn="pair-2"] [data-mn-monogram]') as HTMLElement;
    expect(samBadge.dataset.mnMonogram).toBe('S');
    expect(samBadge.style.background).toBe('rgb(255, 235, 192)');

    // "You" resolves to Maya's initial "M" in soft mint when project has user participant displayName="Maya"
    const youBadge = screen.querySelector('[data-mn="activity-connected"] [data-mn-monogram]') as HTMLElement;
    expect(youBadge.dataset.mnMonogram).toBe('M');
    expect(youBadge.style.background).toBe('rgb(207, 245, 228)');

    // Cabin space thumbnail resolves cleanly from space-girls-cabin asset
    const cabinThumb = screen.querySelector('[data-mn="activity-space"] [data-mn-space-thumb="asset"] img') as HTMLImageElement;
    expect(cabinThumb).not.toBeNull();
    expect(cabinThumb.getAttribute('src')).toBe('/assets/figma/space/assets/girls-cabin.png');

    // Pair 1 & 2 Muses use project avatars
    expect(screen.querySelector('[data-mn="pair-1-muse"] img')?.getAttribute('src')).toBe(
      '/assets/avatars/spaces-muse-right.png',
    );
    expect(screen.querySelector('[data-mn="pair-2-muse"] img')?.getAttribute('src')).toBe(
      '/assets/avatars/spaces-muse-left.png',
    );
  });

  it('falls back cleanly to MN_ASSETS plushies in monogram mode when the project has no agent avatars and inherits overrides across locales', () => {
    const project = createEmptyProject('monogram fallback');
    project.locales[project.defaultLocale].strings[spaceStringKey('intro-connect', 'avatarMode')] = 'monogram';
    project.locales[project.defaultLocale].strings[spaceStringKey('intro-connect', 'connection3')] = '';
    project.locales['ja-JP'] = {
      text: {},
      timing: {},
      participants: {},
      strings: {
        [spaceStringKey('intro-connect', 'connection1')]: 'ダン',
      },
    };

    const screen = render({ project, locale: 'ja-JP', beatId: 'intro-connect', animate: false, state: 'connected' });
    expect(screen.dataset.mnAvatarMode).toBe('monogram');
    expect(screen.querySelector('[data-mn="pair-3"]')).toBeNull();

    const imgSrcs = Array.from(screen.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '');
    for (const src of imgSrcs) {
      expect(src).not.toMatch(/\/user-[^/]+\.(png|jpe?g)$/i);
    }

    const pair1Muse = screen.querySelector('[data-mn="pair-1-muse"]') as HTMLElement;
    expect(pair1Muse.dataset.mnAvatarSource).toBe('figma');
    expect(pair1Muse.querySelector('img')?.getAttribute('src')).toBe(`/${MN_ASSETS.museNicole}`);

    const pair2Muse = screen.querySelector('[data-mn="pair-2-muse"]') as HTMLElement;
    expect(pair2Muse.dataset.mnAvatarSource).toBe('figma');
    expect(pair2Muse.querySelector('img')?.getAttribute('src')).toBe(`/${MN_ASSETS.museKatie}`);

    const pair1Badge = screen.querySelector('[data-mn="pair-1"] [data-mn-monogram]') as HTMLElement;
    expect(pair1Badge.dataset.mnMonogram).toBe('ダ');
  });
});
