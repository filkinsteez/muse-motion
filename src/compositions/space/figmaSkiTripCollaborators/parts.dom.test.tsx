import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PHONE_DIMS } from '../../device3d/specs';
import { squircleContour } from '../../device3d/squircle';
import { FIGMA_SCREEN } from '../figmaShared';
import { FLOATING_SHEET_GUTTER, SheetPanel, floatingBottomOutline } from './parts';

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

const W = FIGMA_SCREEN.width;
const H = FIGMA_SCREEN.height;

describe('floating sheet bottom', () => {
  it('follows the display outline exactly one gutter inside it, so the wallpaper gap is even all the way round', () => {
    const { cornerTop, points } = floatingBottomOutline(FLOATING_SHEET_GUTTER);
    expect(cornerTop).toBeCloseTo(H - (PHONE_DIMS.screenCornerRadius / PHONE_DIMS.ptToWorld) * PHONE_DIMS.squirclePullbackRatio, 6);
    expect(points[0]!.x).toBeCloseTo(FLOATING_SHEET_GUTTER, 6);
    expect(points[0]!.y).toBeCloseTo(cornerTop, 6);
    expect(points[points.length - 1]!.x).toBeCloseTo(W - FLOATING_SHEET_GUTTER, 6);
    expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(H - FLOATING_SHEET_GUTTER, 6);

    const display = squircleContour({
      width: W,
      height: H,
      cornerRadius: PHONE_DIMS.screenCornerRadius / PHONE_DIMS.ptToWorld,
      exponent: PHONE_DIMS.squircleExponent,
      pullbackRatio: PHONE_DIMS.squirclePullbackRatio,
      segmentsPerCorner: 2000,
      straightSubdivisions: 400,
    }).map((p) => ({ x: p.x + W / 2, y: H / 2 - p.y }));
    for (const p of points) {
      const gap = Math.min(...display.map((d) => Math.hypot(d.x - p.x, d.y - p.y)));
      expect(gap).toBeGreaterThan(FLOATING_SHEET_GUTTER - 0.02);
      expect(gap).toBeLessThan(FLOATING_SHEET_GUTTER + 0.05);
    }
  });

  it('never lets a square-cornered piece reach the rounded bottom while the top edge glides down', () => {
    const screenTop = 494;
    const height = 844 - screenTop;
    const radius = 44;
    const { cornerTop } = floatingBottomOutline(FLOATING_SHEET_GUTTER);
    for (const inset of [0, 12.5, 37]) {
      act(() =>
        root.render(
          <div>
            <SheetPanel
              screenLeft={8}
              screenTop={screenTop}
              width={377}
              height={height}
              inset={inset}
              radius={radius}
              bottom="floating"
              background="#fff"
              shadow="none"
            />
          </div>,
        ),
      );
      const [, topCap, middle] = Array.from(container.firstElementChild!.children) as HTMLElement[];
      const middleBottom = parseFloat(middle!.style.top) + parseFloat(middle!.style.height);
      const scale = Number(/scaleY\(([\d.]+)\)/.exec(middle!.style.transform)?.[1] ?? 1);
      const middleTop = middleBottom - parseFloat(middle!.style.height) * scale;
      // The middle's square corners stay above the curve; the top cap's sit inside the middle's straight sides.
      expect(middleBottom).toBeLessThan(cornerTop - screenTop);
      expect(middleTop).toBeCloseTo(radius + inset, 3);
      expect(parseFloat(topCap!.style.height) + inset).toBeGreaterThan(middleTop);
      const cap = container.querySelector('svg')!;
      expect(parseFloat(cap.style.top)).toBeLessThan(middleBottom);
      expect(parseFloat(cap.style.top) + Number(cap.getAttribute('height'))).toBeCloseTo(height, 6);
    }
  });
});
