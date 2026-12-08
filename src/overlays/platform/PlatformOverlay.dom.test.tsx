import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PlatformOverlay, type PlatformOverlayProps } from './PlatformOverlay';
import { PLATFORM_IDS, PLATFORM_SAFE_ZONES, safeZoneRect } from './platforms';
import { estimateTextWidth } from './textFit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(props: PlatformOverlayProps | PlatformOverlayProps[]): SVGSVGElement[] {
  const list = Array.isArray(props) ? props : [props];
  act(() =>
    root.render(
      <>
        {list.map((p, i) => (
          <PlatformOverlay key={i} {...p} />
        ))}
      </>,
    ),
  );
  return [...host.querySelectorAll<SVGSVGElement>('svg[data-testid="platform-overlay"]')];
}

describe('PlatformOverlay', () => {
  it.each(PLATFORM_IDS)('%s: draws a 1080x1920 vector overlay with placeholder text only', (platform) => {
    const [svg] = render({ platform });
    expect(svg).toBeDefined();
    expect(svg!.getAttribute('viewBox')).toBe('0 0 1080 1920');
    expect(svg!.dataset.platform).toBe(platform);
    expect(svg!.textContent).toContain('muse');
    expect(svg!.textContent).toContain('… more');
    expect(svg!.textContent).toMatch(/Original audio/);
    // Generic shapes only: no bitmaps, external references, or embedded fonts.
    expect(svg!.querySelectorAll('image, use, foreignObject, font-face').length).toBe(0);
    for (const el of svg!.querySelectorAll('*')) {
      expect(el.getAttribute('href') ?? el.getAttribute('xlink:href')).toBeNull();
    }
    for (const region of ['topBar', 'actionColumn', 'bottomInfo', 'progressBar']) {
      expect(svg!.querySelector(`[data-region="${region}"]`), region).not.toBeNull();
    }
    expect(svg!.querySelector('[data-testid="platform-safe-zone"]')).toBeNull();
    expect(svg!.querySelector('[data-testid="platform-review-label"]')).toBeNull();
  });

  it('applies opacity and fills its positioned parent without catching pointer events', () => {
    const [svg] = render({ platform: 'tiktok', opacity: 0.4 });
    expect(svg!.style.opacity).toBe('0.4');
    expect(svg!.style.width).toBe('100%');
    expect(svg!.style.pointerEvents).toBe('none');
  });

  it.each(PLATFORM_IDS)('%s: outlines PLATFORM_SAFE_ZONES when showSafeZone is on', (platform) => {
    const [svg] = render({ platform, showSafeZone: true });
    const zone = PLATFORM_SAFE_ZONES[platform];
    const group = svg!.querySelector('[data-testid="platform-safe-zone"]')!;
    expect(group.getAttribute('data-insets')).toBe(`${zone.top},${zone.right},${zone.bottom},${zone.left}`);
    const rect = group.querySelector('rect')!;
    const expected = safeZoneRect(zone);
    expect(Number(rect.getAttribute('x'))).toBe(expected.x);
    expect(Number(rect.getAttribute('y'))).toBe(expected.y);
    expect(Number(rect.getAttribute('width'))).toBe(expected.width);
    expect(Number(rect.getAttribute('height'))).toBe(expected.height);
  });

  it('draws the Reels tab bar only when asked, and grows the safe zone to match', () => {
    const [plain, nav, shorts] = render([
      { platform: 'reels', showSafeZone: true },
      { platform: 'reels', showSafeZone: true, bottomNav: true },
      { platform: 'shorts', bottomNav: true },
    ]);
    expect(plain!.querySelector('[data-region="bottomNav"]')).toBeNull();
    expect(nav!.querySelector('[data-region="bottomNav"]')).not.toBeNull();
    expect(shorts!.querySelector('[data-region="bottomNav"]')).toBeNull();
    const zone = PLATFORM_SAFE_ZONES.reels;
    expect(nav!.querySelector('[data-testid="platform-safe-zone"]')!.getAttribute('data-insets')).toBe(
      `${zone.top},${zone.right},${zone.bottom + 140},${zone.left}`,
    );
  });

  it('draws TikTok with tabs, no LIVE icon, and its tab bar', () => {
    const [svg] = render({ platform: 'tiktok' });
    const top = svg!.querySelector('[data-region="topBar"]')!;
    expect(top.textContent).toBe('FollowingFor You');
    expect(top.querySelector('[data-icon="search"]')).not.toBeNull();
    expect(svg!.querySelectorAll('[data-region="topBar"] [data-icon]').length).toBe(1);
    const nav = svg!.querySelector('[data-region="bottomNav"]')!;
    expect(nav.textContent).toBe('HomeFriendsInboxProfile');
    expect(nav.querySelector('[data-part="nav:create"]')).not.toBeNull();
  });

  it('draws nothing in the Reels top bar and no top scrim', () => {
    const [svg] = render({ platform: 'reels' });
    expect(svg!.querySelector('[data-region="topBar"]')!.childElementCount).toBe(0);
    const topScrim = [...svg!.querySelectorAll('rect')].find((r) => r.getAttribute('fill')?.includes('pov-top'));
    expect(topScrim).toBeUndefined();
  });

  it.each(PLATFORM_IDS)('%s: fits caption lines to the layout width and keeps “… more”', (platform) => {
    const [svg] = render({ platform });
    const line2 = svg!.querySelector('[data-part="caption:2"]')!;
    expect(line2.textContent!.endsWith('… more')).toBe(true);
    const max = Number(line2.getAttribute('data-max-width'));
    expect(estimateTextWidth(line2.textContent!, Number(line2.getAttribute('font-size')), 600)).toBeLessThanOrEqual(max);
    const line1 = svg!.querySelector('[data-part="caption:1"]')!;
    expect(line1.textContent).toBe('Get more done together with Muse.');
  });

  it('shows the review label and progress', () => {
    const [svg] = render({ platform: 'reels', label: true, progress: 0.5 });
    expect(svg!.querySelector('[data-testid="platform-review-label"]')!.textContent).toBe('REVIEW ONLY · Reels UI mock-up');
    const bars = svg!.querySelectorAll('[data-region="progressBar"] rect');
    expect(Number(bars[1]!.getAttribute('width'))).toBe(540);
    const [custom] = render({ platform: 'shorts', label: 'Draft v2', progress: 7 });
    expect(custom!.querySelector('[data-testid="platform-review-label"]')!.textContent).toBe('Draft v2');
    expect(Number(custom!.querySelectorAll('[data-region="progressBar"] rect')[1]!.getAttribute('width'))).toBe(1080);
  });

  it('keeps defs ids unique when several overlays share a page', () => {
    const svgs = render(PLATFORM_IDS.map((platform) => ({ platform })));
    const ids = svgs.flatMap((svg) => [...svg.querySelectorAll('[id]')].map((el) => el.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const svg of svgs) {
      const filter = svg.querySelector('filter')!.id;
      expect(svg.querySelector(`[filter="url(#${filter})"]`)).not.toBeNull();
    }
  });
});
