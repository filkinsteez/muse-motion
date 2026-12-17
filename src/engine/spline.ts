/**
 * Shape-preserving piecewise cubic Hermite interpolation (PCHIP: Fritsch–Carlson interior slopes with the
 * non-centered three-point end slopes, as in SciPy's `PchipInterpolator`).
 *
 * The curve is C¹ through every knot and never overshoots: between two knots it stays within their values, and a
 * knot where the data turns around or flattens gets zero slope, so a channel that holds still between two knots
 * stays exactly still there.
 */
export function pchipSlopes(xs: readonly number[], ys: readonly number[]): number[] {
  const n = xs.length;
  if (n < 2) return new Array<number>(n).fill(0);
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1]! - xs[i]!);
    d.push(h[i]! > 0 ? (ys[i + 1]! - ys[i]!) / h[i]! : 0);
  }
  if (n === 2) return [d[0]!, d[0]!];
  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = d[i - 1]!;
    const b = d[i]!;
    if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) continue;
    const w1 = 2 * h[i]! + h[i - 1]!;
    const w2 = h[i]! + 2 * h[i - 1]!;
    m[i] = (w1 + w2) / (w1 / a + w2 / b);
  }
  m[0] = endSlope(h[0]!, h[1]!, d[0]!, d[1]!);
  m[n - 1] = endSlope(h[n - 2]!, h[n - 3]!, d[n - 2]!, d[n - 3]!);
  return m;
}

function endSlope(h0: number, h1: number, d0: number, d1: number): number {
  if (h0 + h1 <= 0) return 0;
  const m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (Math.sign(m) !== Math.sign(d0)) return 0;
  if (Math.sign(d0) !== Math.sign(d1) && Math.abs(m) > Math.abs(3 * d0)) return 3 * d0;
  return m;
}

/** Cubic Hermite value at `x` given knots, values, and slopes; clamps to the end values outside the knots. */
export function hermiteAt(xs: readonly number[], ys: readonly number[], slopes: readonly number[], x: number): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (n === 1 || x <= xs[0]!) return ys[0]!;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let i = 0;
  while (i < n - 2 && x >= xs[i + 1]!) i++;
  const h = xs[i + 1]! - xs[i]!;
  if (h <= 0) return ys[i + 1]!;
  const t = (x - xs[i]!) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * ys[i]! +
    (t3 - 2 * t2 + t) * h * slopes[i]! +
    (-2 * t3 + 3 * t2) * ys[i + 1]! +
    (t3 - t2) * h * slopes[i + 1]!
  );
}

/** Monotone cubic through (xs[i], ys[i]); `xs` must be strictly increasing. */
export function monotoneCubic(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const slopes = pchipSlopes(xs, ys);
  return (x) => hermiteAt(xs, ys, slopes, x);
}
