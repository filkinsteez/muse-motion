import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { buildEndFrame, buildSchedule, regionReveal } from './animation';
import { spaceString, spaceStringKey } from './strings';
import { BUILD, BUILD_ORDER, CONTENT, SPACE_REGIONS, SPACE_SCREEN, STRING_DEFAULTS, type SpaceRegion } from './tokens';

describe('buildSchedule', () => {
  it('reveals regions in BUILD_ORDER with the newest card last, after a pause', () => {
    const steps = buildSchedule(24);
    expect(steps.map((s) => s.id)).toEqual([...BUILD_ORDER]);
    expect(steps.at(-1)?.id).toBe('card-r1-left');
    const starts = steps.map((s) => s.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    expect(starts.slice(0, 4)).toEqual([0, 4, 8, 12]);
    expect(steps.at(-1)!.start - steps.at(-2)!.start).toBe(4 + 8);
    expect(steps.every((s) => s.duration === 10)).toBe(true);
    expect(buildEndFrame(24)).toBe(steps.at(-1)!.start + 10);
  });

  it('keeps the same timing in seconds at other frame rates', () => {
    const at24 = buildEndFrame(24) / 24;
    const at60 = buildEndFrame(60) / 60;
    expect(Math.abs(at24 - at60)).toBeLessThan(0.05);
  });
});

describe('regionReveal', () => {
  const step = { id: 'header', start: 10, duration: 10 };
  it('hides a region before its start and settles it after its duration', () => {
    expect(regionReveal(9, step)).toEqual({ visible: false, opacity: 0, shiftY: BUILD.shiftPx });
    const first = regionReveal(10, step);
    expect(first.visible).toBe(true);
    expect(first.opacity).toBeGreaterThan(0);
    expect(first.opacity).toBeLessThan(1);
    expect(regionReveal(19, step)).toEqual({ visible: true, opacity: 1, shiftY: 0 });
    expect(regionReveal(5000, step)).toEqual({ visible: true, opacity: 1, shiftY: 0 });
  });

  it('shows regions without a step (static build)', () => {
    expect(regionReveal(-100, undefined)).toEqual({ visible: true, opacity: 1, shiftY: 0 });
  });
});

describe('SPACE_REGIONS', () => {
  const top = 154;
  const bottom = CONTENT.top + CONTENT.height;
  const solid = (r: SpaceRegion) => ({
    x0: r.x + (r.fade?.left ?? 0),
    x1: r.x + r.width - (r.fade?.right ?? 0),
    y0: r.y + (r.fade?.top ?? 0),
    y1: r.y + r.height - (r.fade?.bottom ?? 0),
  });

  it('covers every content pixel at full alpha, so the finished build equals the Figma frame', () => {
    for (const r of SPACE_REGIONS) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(top);
      expect(r.x + r.width).toBeLessThanOrEqual(SPACE_SCREEN.width);
      expect(r.y + r.height).toBeLessThanOrEqual(bottom);
    }
    const solids = SPACE_REGIONS.map(solid);
    let uncovered = 0;
    for (let y = top + 0.25; y < bottom; y += 0.5) {
      for (let x = 0.25; x < SPACE_SCREEN.width; x += 0.5) {
        if (!solids.some((s) => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1)) uncovered++;
      }
    }
    expect(uncovered).toBe(0);
  });

  it('draws a ramped window above, and reveals it before, the window it fades into', () => {
    const buildIndex = (id: string) => BUILD_ORDER.indexOf(id);
    SPACE_REGIONS.forEach((a, ai) => {
      SPACE_REGIONS.forEach((b, bi) => {
        if (a === b) return;
        const o = {
          x0: Math.max(a.x, b.x),
          x1: Math.min(a.x + a.width, b.x + b.width),
          y0: Math.max(a.y, b.y),
          y1: Math.min(a.y + a.height, b.y + b.height),
        };
        if (o.x1 <= o.x0 || o.y1 <= o.y0) return;
        const inside = (s: ReturnType<typeof solid>) => o.x0 >= s.x0 && o.x1 <= s.x1 && o.y0 >= s.y0 && o.y1 <= s.y1;
        const aFades = !inside(solid(a));
        const bFades = !inside(solid(b));
        if (aFades && !bFades) {
          expect(buildIndex(a.id)).toBeLessThan(buildIndex(b.id));
          expect(ai).toBeGreaterThan(bi);
        }
      });
    });
  });

  it('builds every region exactly once', () => {
    expect([...BUILD_ORDER].sort()).toEqual(SPACE_REGIONS.map((r) => r.id).sort());
  });
});

describe('spaceString', () => {
  it('reads space:<beatId>:<key> locale strings and falls back to the Figma defaults', () => {
    const project = createEmptyProject('space strings');
    const locale = project.defaultLocale;
    expect(spaceString(project, locale, 'payoff-phone', 'menu')).toBe(STRING_DEFAULTS.menu);
    project.locales[locale].strings[spaceStringKey('payoff-phone', 'menu')] = 'メニュー';
    expect(spaceString(project, locale, 'payoff-phone', 'menu')).toBe('メニュー');
    expect(spaceString(project, locale, undefined, 'menu')).toBe(STRING_DEFAULTS.menu);
  });
});
