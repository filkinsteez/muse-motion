import type { FormatSpec } from './formats';
import type { PhoneRest, PlateFit, Rect } from './schema';

/** Displayed plate rect in frame px: fit (cover/contain) × fit.scale, centered, then offset. */
export function plateRect(plate: { width: number; height: number }, fit: PlateFit, format: FormatSpec): Rect {
  const sx = format.width / plate.width;
  const sy = format.height / plate.height;
  const k = (fit.mode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy)) * fit.scale;
  const width = plate.width * k;
  const height = plate.height * k;
  return {
    x: (format.width - width) / 2 + fit.offsetX,
    y: (format.height - height) / 2 + fit.offsetY,
    width,
    height,
  };
}

export function normToRect(norm: Rect, within: Rect): Rect {
  return {
    x: within.x + norm.x * within.width,
    y: within.y + norm.y * within.height,
    width: norm.width * within.width,
    height: norm.height * within.height,
  };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function intersection(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Device rect at rest; deviceAspect = width / height. */
export function phoneRestRect(rest: PhoneRest, deviceAspect: number): Rect {
  const width = rest.height * deviceAspect;
  return { x: rest.cx - width / 2, y: rest.cy - rest.height / 2, width, height: rest.height };
}
