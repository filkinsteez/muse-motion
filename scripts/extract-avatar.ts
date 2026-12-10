// Auto-centering circular avatar extractor using ffmpeg-static + pngjs.
// Detects the character head's non-white foreground bounds inside a video frame or image,
// centers the face at (0.5, 0.5) filling ~78-84% of the inscribed circle, exports a 512x512 PNG,
// and renders a circular contact-strip QA preview.
//
// Usage:
//   npx tsx scripts/extract-avatar.ts --input <video-or-image> --out <output.png> [options]
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import {
  analyzeAvatarPng,
  DEFAULT_AVATAR_ANALYZE_OPTIONS,
  evaluateAvatarMetrics,
  isBackgroundPixel,
  type AvatarIssue,
  type AvatarMetrics,
} from '../cli/avatarAudit';
import { runFfmpeg } from '../server/media/ffmpeg';

export type ExtractSide = 'full' | 'left' | 'right';

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HeadBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  fgBottom: number;
  width: number;
  centerX: number;
  hasBodyBelow: boolean;
  narrowCrown: boolean;
}

export interface CropBox {
  x: number;
  y: number;
  size: number;
}

export interface DetectCropOptions {
  side?: ExtractSide;
  /** Optional explicit search region: values <= 1 are treated as normalized 0..1 fractions; > 1 as pixels. */
  region?: PixelRect;
  /** Target ratio of head width to circular diameter (default 0.81, aiming for ~78-84% circle coverage). */
  targetFill?: number;
  /** Top headroom fraction above head crown for bust/seated portraits (default 0.095). */
  headroom?: number;
  whiteThreshold?: number;
  alphaThreshold?: number;
}

export interface CropPlan {
  roi: PixelRect;
  head: HeadBounds;
  crop: CropBox;
  estimatedMetrics: AvatarMetrics;
}

export interface ExtractAvatarOptions extends DetectCropOptions {
  input: string;
  out: string;
  frame?: number;
  size?: number;
  previewPath?: string | null;
}

export interface ExtractAvatarResult {
  input: string;
  out: string;
  previewPath: string | null;
  sourceSize: { width: number; height: number };
  roi: PixelRect;
  head: HeadBounds;
  crop: CropBox;
  metrics: AvatarMetrics;
  issues: AvatarIssue[];
}

const USAGE = `Extract an auto-centered 512x512 circular-ready avatar PNG from a video frame or image,
plus a circular contact-strip QA preview.

Usage:
  npx tsx scripts/extract-avatar.ts --input <video-or-image> --out <output.png> [options]

Options:
  -i, --input <path>          Source video (.mov/.mp4/...) or image (.png/.jpg/.webp) [required]
  -o, --out <path>            Output 512x512 PNG path [required]
  --frame <n>                 0-based video frame index to extract (default: 10)
  --side <full|left|right>    Search ROI preset: full image, left half, or right half (default: full)
  --region <x,y,w,h>          Custom normalized (0..1) or pixel ROI overriding --side
  --fill <ratio>              Target head-width fraction of circle diameter (default: 0.81; range 0.65..0.92)
  --headroom <ratio>          Top headroom fraction above crown for bust portraits (default: 0.095)
  --size <px>                 Output square dimension in px (default: 512)
  --preview <path>            Circular contact-strip preview PNG (default: <out-stem>.preview.png)
  --no-preview                Skip writing the circular contact-strip preview
  --white-threshold <0..255>  Near-white studio background threshold (default: 244)
  --json                      Print machine-readable JSON result
  -h, --help                  Show this help`;

const OPTIONS = {
  input: { type: 'string', short: 'i' },
  out: { type: 'string', short: 'o' },
  frame: { type: 'string' },
  side: { type: 'string' },
  region: { type: 'string' },
  fill: { type: 'string' },
  headroom: { type: 'string' },
  size: { type: 'string' },
  preview: { type: 'string' },
  'no-preview': { type: 'boolean', default: false },
  'white-threshold': { type: 'string' },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff']);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Resolves the integer pixel search ROI for a given side preset or explicit region. */
export function resolveSearchRoi(
  width: number,
  height: number,
  side: ExtractSide = 'full',
  region?: PixelRect,
): PixelRect {
  if (region) {
    const isNorm =
      region.x >= 0 &&
      region.y >= 0 &&
      region.width > 0 &&
      region.height > 0 &&
      region.x <= 1 &&
      region.y <= 1 &&
      region.width <= 1 &&
      region.height <= 1;
    const x0 = clamp(Math.floor(isNorm ? region.x * width : region.x), 0, Math.max(0, width - 1));
    const y0 = clamp(Math.floor(isNorm ? region.y * height : region.y), 0, Math.max(0, height - 1));
    const rw = Math.max(1, Math.round(isNorm ? region.width * width : region.width));
    const rh = Math.max(1, Math.round(isNorm ? region.height * height : region.height));
    return {
      x: x0,
      y: y0,
      width: Math.min(width - x0, rw),
      height: Math.min(height - y0, rh),
    };
  }

  switch (side) {
    case 'full':
      return { x: 0, y: 0, width, height };
    case 'left':
      return { x: 0, y: 0, width: Math.round(width * 0.5), height: Math.round(height * 0.78) };
    case 'right': {
      const startX = Math.round(width * 0.5);
      return { x: startX, y: 0, width: width - startX, height: Math.round(height * 0.78) };
    }
    default: {
      const unhandled: never = side;
      throw new Error(`Unsupported side preset: ${String(unhandled)}`);
    }
  }
}

interface HorizontalRun {
  x0: number;
  x1: number;
}

function rowForegroundRuns(
  png: Pick<PNG, 'width' | 'height' | 'data'>,
  y: number,
  xStart: number,
  xEnd: number,
  minRunPx: number,
  whiteThreshold: number,
  alphaThreshold: number,
): HorizontalRun[] {
  const runs: HorizontalRun[] = [];
  let inRun = false;
  let runStart = 0;
  const rowBase = y * png.width;

  for (let x = xStart; x < xEnd; x++) {
    const idx = (rowBase + x) * 4;
    const fg = !isBackgroundPixel(
      png.data[idx]!,
      png.data[idx + 1]!,
      png.data[idx + 2]!,
      png.data[idx + 3]!,
      whiteThreshold,
      alphaThreshold,
    );
    if (fg) {
      if (!inRun) {
        inRun = true;
        runStart = x;
      }
    } else if (inRun) {
      if (x - runStart >= minRunPx) runs.push({ x0: runStart, x1: x - 1 });
      inRun = false;
    }
  }
  if (inRun && xEnd - runStart >= minRunPx) runs.push({ x0: runStart, x1: xEnd - 1 });
  return runs;
}

/**
 * Detects the character head's non-white foreground bounds inside `roi`.
 * Tracks the connected crown silhouette downward so desks, chairs, props, or partner
 * characters outside the head envelope do not distort horizontal centering.
 */
export function detectHeadBounds(
  png: Pick<PNG, 'width' | 'height' | 'data'>,
  roi: PixelRect,
  whiteThreshold = DEFAULT_AVATAR_ANALYZE_OPTIONS.whiteThreshold,
  alphaThreshold = DEFAULT_AVATAR_ANALYZE_OPTIONS.alphaThreshold,
): HeadBounds {
  const xStart = clamp(roi.x, 0, png.width);
  const xEnd = clamp(roi.x + roi.width, xStart, png.width);
  const yStart = clamp(roi.y, 0, png.height);
  const yEnd = clamp(roi.y + roi.height, yStart, png.height);
  const roiW = xEnd - xStart;
  const roiH = yEnd - yStart;

  const minRunPx = Math.max(3, Math.round(roiW * 0.008));
  const crownMinWidth = Math.max(6, Math.round(roiW * 0.025));

  const runsByRow = new Map<number, HorizontalRun[]>();
  for (let y = yStart; y < yEnd; y++) {
    const runs = rowForegroundRuns(png, y, xStart, xEnd, minRunPx, whiteThreshold, alphaThreshold);
    if (runs.length > 0) runsByRow.set(y, runs);
  }

  // Locate the first sustained crown row (at least 3 consecutive foreground rows).
  let headTop = -1;
  let crownRun: HorizontalRun | null = null;
  for (let y = yStart; y < yEnd - 2; y++) {
    const r0 = runsByRow.get(y);
    const r1 = runsByRow.get(y + 1);
    const r2 = runsByRow.get(y + 2);
    if (!r0 || !r1 || !r2) continue;
    const candidate = r0.reduce<HorizontalRun | null>((best, run) => {
      const w = run.x1 - run.x0 + 1;
      if (w < crownMinWidth) return best;
      if (!best || w > best.x1 - best.x0 + 1) return run;
      return best;
    }, null);
    if (candidate) {
      headTop = y;
      crownRun = candidate;
      break;
    }
  }

  if (headTop < 0 || !crownRun) {
    throw new Error(
      `No non-white foreground detected inside ROI (${xStart},${yStart} ${roiW}x${roiH}) with whiteThreshold=${whiteThreshold}.`,
    );
  }

  // Trace the connected silhouette downward from headTop, bridging small internal white
  // bands (e.g. white headbands or glossy highlights) within the head envelope.
  interface RowSpan {
    y: number;
    x0: number;
    x1: number;
    width: number;
  }

  const spans: RowSpan[] = [{ y: headTop, x0: crownRun.x0, x1: crownRun.x1, width: crownRun.x1 - crownRun.x0 + 1 }];
  let prevX0 = crownRun.x0;
  let prevX1 = crownRun.x1;
  let emptyStreak = 0;
  const stepTol = Math.max(12, Math.round(roiW * 0.04));

  for (let y = headTop + 1; y < yEnd; y++) {
    const runs = runsByRow.get(y);
    if (!runs) {
      emptyStreak++;
      if (emptyStreak >= 8) break;
      continue;
    }
    const overlapping = runs.filter((r) => r.x1 >= prevX0 - stepTol && r.x0 <= prevX1 + stepTol);
    if (overlapping.length === 0) {
      emptyStreak++;
      if (emptyStreak >= 8) break;
      continue;
    }
    emptyStreak = 0;
    const x0 = Math.min(...overlapping.map((r) => r.x0));
    const x1 = Math.max(...overlapping.map((r) => r.x1));
    spans.push({ y, x0, x1, width: x1 - x0 + 1 });
    prevX0 = x0;
    prevX1 = x1;
  }

  const fgBottom = spans[spans.length - 1]!.y;
  const totalFgHeight = Math.max(1, fgBottom - headTop + 1);

  // Smooth the horizontal width curve so tiny fur tufts don't cause false stops.
  const spanWidthAt = (targetDy: number): number => {
    const window: number[] = [];
    for (const s of spans) {
      const d = s.y - headTop;
      if (Math.abs(d - targetDy) <= 2) window.push(s.width);
    }
    if (window.length === 0) return spans[spans.length - 1]!.width;
    return quantile(window, 0.5);
  };

  // Walk top-down from the crown to locate the head's cheek equator: the first depth `dy` past any
  // narrow crown accessory (e.g. beanie pom-pom) where `w(dy) <= 2.1 * dy` (circle midpoint) and
  // width has stabilized rather than still flaring out below a pom-pom. This stops cleanly above
  // chairs, laptops, mugs, plants, and desks.
  const minEquatorDy = Math.max(16, Math.round(roiH * 0.08));
  const maxEquatorDy = Math.min(totalFgHeight - 1, Math.round(roiH * 0.55));
  let estH = Math.max(16, Math.min(totalFgHeight, Math.round(roiH * 0.35)));
  let equatorFound = false;

  for (const s of spans) {
    const dy = s.y - headTop;
    if (dy < minEquatorDy) continue;
    if (dy > maxEquatorDy) break;
    const wNow = spanWidthAt(dy);
    const step = Math.max(8, Math.round(dy * 0.16));
    const wAhead = spanWidthAt(Math.min(totalFgHeight - 1, dy + step));
    if (wNow <= 2.1 * dy && wAhead <= wNow * 1.12) {
      estH = Math.max(16, Math.round(wNow));
      equatorFound = true;
      break;
    }
  }

  if (!equatorFound) {
    const upperSpans = spans.filter((s) => s.y - headTop <= Math.max(24, totalFgHeight * 0.45));
    estH = Math.max(16, Math.round(quantile(upperSpans.map((s) => s.width), 0.85)));
  }

  // Refine head left/right bounds across the clean upper cheek dome [0.22*estH .. 0.64*estH],
  // staying strictly above shoulders, chair backs, and laptops.
  let headLeft = crownRun.x0;
  let headRight = crownRun.x1;
  for (let iter = 0; iter < 4; iter++) {
    const bandTop = headTop + estH * 0.22;
    const bandBot = headTop + estH * 0.64;
    const band = spans.filter((s) => s.y >= bandTop && s.y <= bandBot);
    const active = band.length >= 3 ? band : spans.slice(0, Math.max(1, Math.min(spans.length, Math.round(estH * 0.65))));

    headLeft = quantile(
      active.map((s) => s.x0),
      0.1,
    );
    headRight = quantile(
      active.map((s) => s.x1),
      0.9,
    );
    const nextEst = Math.max(16, headRight - headLeft);
    if (Math.abs(nextEst - estH) <= 2) {
      estH = nextEst;
      break;
    }
    estH = nextEst;
  }

  const width = Math.max(12, headRight - headLeft);
  const centerX = (headLeft + headRight) / 2;

  // Detect tall narrow crown accessories (e.g. a beanie pom-pom) so we don't add excessive headroom.
  const crownSlice = spans.filter((s) => s.y >= headTop && s.y <= headTop + width * 0.16);
  const crownAvgW =
    crownSlice.length > 0 ? crownSlice.reduce((acc, s) => acc + s.width, 0) / crownSlice.length : width;
  const narrowCrown = crownAvgW < width * 0.42;

  const hasBodyBelow = totalFgHeight > width * 1.15;
  const headBottom = Math.min(fgBottom, Math.round(headTop + width));

  return {
    left: Math.round(headLeft),
    right: Math.round(headRight),
    top: headTop,
    bottom: headBottom,
    fgBottom,
    width: Math.round(width),
    centerX,
    hasBodyBelow,
    narrowCrown,
  };
}

/** Renders a virtual cropped square from `png` into a small RGBA buffer (padding OOB pixels with pure white). */
export function renderVirtualCropPng(
  png: Pick<PNG, 'width' | 'height' | 'data'>,
  crop: CropBox,
  sampleSize = 128,
): Pick<PNG, 'width' | 'height' | 'data'> {
  const data = Buffer.alloc(sampleSize * sampleSize * 4);
  for (let iy = 0; iy < sampleSize; iy++) {
    const sy = Math.floor(crop.y + ((iy + 0.5) / sampleSize) * crop.size);
    for (let ix = 0; ix < sampleSize; ix++) {
      const sx = Math.floor(crop.x + ((ix + 0.5) / sampleSize) * crop.size);
      const dst = (iy * sampleSize + ix) * 4;
      if (sx < 0 || sx >= png.width || sy < 0 || sy >= png.height) {
        data[dst] = 255;
        data[dst + 1] = 255;
        data[dst + 2] = 255;
        data[dst + 3] = 255;
        continue;
      }
      const src = (sy * png.width + sx) * 4;
      const a = png.data[src + 3]!;
      if (a === 255) {
        data[dst] = png.data[src]!;
        data[dst + 1] = png.data[src + 1]!;
        data[dst + 2] = png.data[src + 2]!;
        data[dst + 3] = 255;
      } else {
        const alpha = a / 255;
        const inv = 1 - alpha;
        data[dst] = Math.round(png.data[src]! * alpha + 255 * inv);
        data[dst + 1] = Math.round(png.data[src + 1]! * alpha + 255 * inv);
        data[dst + 2] = Math.round(png.data[src + 2]! * alpha + 255 * inv);
        data[dst + 3] = 255;
      }
    }
  }
  return { width: sampleSize, height: sampleSize, data };
}

/**
 * Computes an auto-centered square crop box for a character head so the face sits at (0.5, 0.5)
 * and fills ~78-84% of the circular avatar mask, verified in closed loop against `analyzeAvatarPng`.
 */
export function computeAvatarCropPlan(
  png: Pick<PNG, 'width' | 'height' | 'data'>,
  options: DetectCropOptions = {},
): CropPlan {
  const side: ExtractSide = options.side ?? 'full';
  const targetFill = clamp(options.targetFill ?? 0.81, 0.65, 0.92);
  const baseHeadroom = clamp(options.headroom ?? 0.095, 0.02, 0.2);
  const whiteThreshold = options.whiteThreshold ?? DEFAULT_AVATAR_ANALYZE_OPTIONS.whiteThreshold;
  const alphaThreshold = options.alphaThreshold ?? DEFAULT_AVATAR_ANALYZE_OPTIONS.alphaThreshold;

  const roi = resolveSearchRoi(png.width, png.height, side, options.region);
  const head = detectHeadBounds(png, roi, whiteThreshold, alphaThreshold);

  const effectiveHeadroom = head.narrowCrown ? Math.min(baseHeadroom, 0.055) : baseHeadroom;
  let size = Math.max(16, Math.round(head.width / targetFill));
  let x = Math.round(head.centerX - size / 2);
  let y = head.hasBodyBelow
    ? Math.round(head.top - effectiveHeadroom * size)
    : Math.round((head.top + head.fgBottom) / 2 - size / 2);

  const measure = (box: CropBox) =>
    analyzeAvatarPng(renderVirtualCropPng(png, box, 128), undefined, {
      sampleGrid: 128,
      whiteThreshold,
      alphaThreshold,
    });

  let metrics = measure({ x, y, size });

  // Closed-loop micro-refinement (max 5 passes) so coverage lands squarely in the ~78-84% band
  // and circular center-of-mass + opposite-edge margins stay tightly centered without clipping the head.
  const targetCoverageMin = 0.76;
  const targetCoverageMax = 0.86;
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;

    // 1. Scale adjustment toward ~80% circular fill while protecting cheek clearance.
    if (metrics.coverage < targetCoverageMin && metrics.coverage > 0.1) {
      const shrink = clamp(Math.sqrt(metrics.coverage / 0.81), 0.84, 0.98);
      const minSafeSize = Math.round(head.width / 0.92);
      const nextSize = Math.max(minSafeSize, Math.round(size * shrink));
      if (nextSize !== size) {
        const cx = x + size / 2;
        const cy = y + size / 2;
        size = nextSize;
        x = Math.round(cx - size / 2);
        y = head.hasBodyBelow
          ? Math.round(head.top - Math.min(effectiveHeadroom, 0.085) * size)
          : Math.round(cy - size / 2);
        changed = true;
      }
    } else if (metrics.coverage > targetCoverageMax && metrics.margins.top < 0.04) {
      const nextSize = Math.round(size * 1.05);
      const cx = x + size / 2;
      size = nextSize;
      x = Math.round(cx - size / 2);
      y = Math.round(head.top - effectiveHeadroom * size);
      changed = true;
    }

    // 2. Horizontal centering safeguard (keeps head dome comfortably inside [0.03, 0.97]).
    if (Math.abs(metrics.centerOfMass.x - 0.5) > 0.035 || metrics.horizontalImbalance > 0.08) {
      const deltaX = Math.round((metrics.centerOfMass.x - 0.5) * size * 0.5);
      if (deltaX !== 0) {
        const minX = Math.round(head.right - 0.97 * size);
        const maxX = Math.round(head.left - 0.03 * size);
        const nextX = minX <= maxX ? clamp(x + deltaX, minX, maxX) : x + deltaX;
        if (nextX !== x) {
          x = nextX;
          changed = true;
        }
      }
    }

    // 3. Vertical balance safeguard (prevents face sinking below center or slicing crown).
    if (metrics.centerOfMass.y > 0.57 && metrics.margins.top > 0.05) {
      const deltaY = Math.round((metrics.centerOfMass.y - 0.53) * size * 0.55);
      const maxY = Math.round(head.top - 0.035 * size);
      const nextY = Math.min(maxY, y + deltaY);
      if (nextY > y) {
        y = nextY;
        changed = true;
      }
    } else if (metrics.centerOfMass.y < 0.44 && metrics.margins.bottom > 0.05) {
      const deltaY = Math.round((0.48 - metrics.centerOfMass.y) * size * 0.55);
      if (deltaY > 0) {
        y -= deltaY;
        changed = true;
      }
    }

    if (!changed) break;
    metrics = measure({ x, y, size });
  }

  return {
    roi,
    head,
    crop: { x, y, size },
    estimatedMetrics: metrics,
  };
}

function blendPixel(
  dst: Buffer,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  if (x < 0 || x >= width || y < 0 || y >= height || alpha <= 0) return;
  const idx = (y * width + x) * 4;
  if (alpha >= 1) {
    dst[idx] = Math.round(r);
    dst[idx + 1] = Math.round(g);
    dst[idx + 2] = Math.round(b);
    dst[idx + 3] = 255;
    return;
  }
  const inv = 1 - alpha;
  dst[idx] = Math.round(r * alpha + dst[idx]! * inv);
  dst[idx + 1] = Math.round(g * alpha + dst[idx + 1]! * inv);
  dst[idx + 2] = Math.round(b * alpha + dst[idx + 2]! * inv);
  dst[idx + 3] = 255;
}

function sampleBilinear(png: Pick<PNG, 'width' | 'height' | 'data'>, u: number, v: number): [number, number, number] {
  const fx = clamp(u, 0, 1) * (png.width - 1);
  const fy = clamp(v, 0, 1) * (png.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(png.width - 1, x0 + 1);
  const y1 = Math.min(png.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const get = (px: number, py: number) => {
    const i = (py * png.width + px) * 4;
    const a = png.data[i + 3]! / 255;
    const inv = 1 - a;
    return [
      png.data[i]! * a + 255 * inv,
      png.data[i + 1]! * a + 255 * inv,
      png.data[i + 2]! * a + 255 * inv,
    ] as const;
  };

  const c00 = get(x0, y0);
  const c10 = get(x1, y0);
  const c01 = get(x0, y1);
  const c11 = get(x1, y1);

  const mix = (k: 0 | 1 | 2) => {
    const top = c00[k] * (1 - tx) + c10[k] * tx;
    const bot = c01[k] * (1 - tx) + c11[k] * tx;
    return top * (1 - ty) + bot * ty;
  };
  return [mix(0), mix(1), mix(2)];
}

function drawCircularAvatar(
  out: PNG,
  avatar: Pick<PNG, 'width' | 'height' | 'data'>,
  cx: number,
  cy: number,
  radius: number,
  ringPx: number,
): void {
  const outer = radius + ringPx;
  const pad = Math.ceil(outer + 6);
  const x0 = Math.max(0, Math.floor(cx - pad));
  const x1 = Math.min(out.width - 1, Math.ceil(cx + pad));
  const y0 = Math.max(0, Math.floor(cy - pad));
  const y1 = Math.min(out.height - 1, Math.ceil(cy + pad));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // Soft drop shadow offset slightly downward
      const sd = Math.hypot(x - cx, y - (cy + 3));
      if (sd <= outer + 5) {
        const shadowAlpha = clamp(1 - Math.max(0, sd - outer) / 5, 0, 1) * 0.1;
        if (shadowAlpha > 0) blendPixel(out.data, out.width, out.height, x, y, 17, 24, 39, shadowAlpha);
      }

      const d = Math.hypot(x - cx, y - cy);
      if (d <= outer + 1) {
        const ringAlpha = clamp(outer + 0.5 - d, 0, 1);
        if (ringAlpha > 0 && ringPx > 0) {
          blendPixel(out.data, out.width, out.height, x, y, 255, 255, 255, ringAlpha);
        }
      }
      if (d <= radius + 1) {
        const maskAlpha = clamp(radius + 0.5 - d, 0, 1);
        if (maskAlpha > 0) {
          const u = (x - (cx - radius)) / (2 * radius);
          const v = (y - (cy - radius)) / (2 * radius);
          const [r, g, b] = sampleBilinear(avatar, u, v);
          blendPixel(out.data, out.width, out.height, x, y, r, g, b, maskAlpha);
        }
      }
    }
  }
}

function drawRoundedRect(
  out: PNG,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  radius: number,
  color: [number, number, number],
): void {
  const r = Math.min(radius, rw / 2, rh / 2);
  const x0 = Math.max(0, Math.floor(rx - 1));
  const x1 = Math.min(out.width - 1, Math.ceil(rx + rw + 1));
  const y0 = Math.max(0, Math.floor(ry - 1));
  const y1 = Math.min(out.height - 1, Math.ceil(ry + rh + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = Math.max(rx + r - x, 0, x - (rx + rw - r));
      const dy = Math.max(ry + r - y, 0, y - (ry + rh - r));
      const dist = Math.hypot(dx, dy);
      const alpha = clamp(r + 0.5 - dist, 0, 1);
      if (alpha > 0) blendPixel(out.data, out.width, out.height, x, y, color[0], color[1], color[2], alpha);
    }
  }
}

/**
 * Renders a circular contact-strip QA preview PNG showing:
 * 1) 256x256 square crop with dashed circular mask outline + center-of-mass crosshair
 * 2) 256x256 hero circular preview
 * 3) 128x128 header/mark circular preview
 * 4) 56x56 chat-row circular preview next to a mock reply pill
 */
export function renderAvatarPreviewStrip(
  avatar: Pick<PNG, 'width' | 'height' | 'data'>,
  metrics: AvatarMetrics,
  passed: boolean,
): PNG {
  const width = 928;
  const height = 320;
  const out = new PNG({ width, height });

  // Fill soft studio neutral canvas (#EEF0F4)
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 238;
    out.data[i + 1] = 240;
    out.data[i + 2] = 244;
    out.data[i + 3] = 255;
  }

  // Panel 1: 256x256 square crop with circular guide + center crosshair + center-of-mass dot
  const sqX = 24;
  const sqY = 32;
  const sqS = 256;
  const sqR = sqS / 2;
  const sqCx = sqX + sqR;
  const sqCy = sqY + sqR;

  for (let dy = 0; dy < sqS; dy++) {
    const v = (dy + 0.5) / sqS;
    for (let dx = 0; dx < sqS; dx++) {
      const u = (dx + 0.5) / sqS;
      const [r, g, b] = sampleBilinear(avatar, u, v);
      const dist = Math.hypot(dx + 0.5 - sqR, dy + 0.5 - sqR);
      // Lightly tint outside-circle corners so circular framing is immediately legible
      if (dist > sqR) {
        blendPixel(out.data, width, height, sqX + dx, sqY + dy, r * 0.88 + 20, g * 0.88 + 22, b * 0.88 + 26, 1);
      } else {
        blendPixel(out.data, width, height, sqX + dx, sqY + dy, r, g, b, 1);
      }

      // Dashed circular mask outline
      if (Math.abs(dist - sqR) <= 1.2) {
        const angle = Math.atan2(dy + 0.5 - sqR, dx + 0.5 - sqR);
        if (Math.sin(angle * 24) > -0.25) {
          blendPixel(out.data, width, height, sqX + dx, sqY + dy, 37, 99, 235, 0.9);
        }
      }
    }
  }

  // Subtle center crosshair at (0.5, 0.5)
  for (let d = -10; d <= 10; d++) {
    blendPixel(out.data, width, height, Math.round(sqCx + d), Math.round(sqCy), 15, 23, 42, 0.55);
    blendPixel(out.data, width, height, Math.round(sqCx), Math.round(sqCy + d), 15, 23, 42, 0.55);
  }

  // Center-of-mass marker dot (emerald if PASS, red if FAIL)
  const comPx = sqX + metrics.centerOfMass.x * sqS;
  const comPy = sqY + metrics.centerOfMass.y * sqS;
  const dotColor: [number, number, number] = passed ? [16, 185, 129] : [239, 68, 68];
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= 5.5) {
        blendPixel(out.data, width, height, Math.round(comPx + dx), Math.round(comPy + dy), 255, 255, 255, 1);
      }
      if (d <= 3.8) {
        blendPixel(out.data, width, height, Math.round(comPx + dx), Math.round(comPy + dy), dotColor[0], dotColor[1], dotColor[2], 1);
      }
    }
  }

  // Panel 2: 256px hero circular mask
  drawCircularAvatar(out, avatar, 440, 160, 128, 3);

  // Panel 3: 128px medium circular mask
  drawCircularAvatar(out, avatar, 660, 160, 64, 2.5);

  // Panel 4: 56px chat-row avatar beside mock light-gray chat pill
  drawCircularAvatar(out, avatar, 780, 160, 28, 1.5);
  drawRoundedRect(out, 818, 134, 86, 52, 26, [233, 234, 235]);
  // Minimal mock message bars inside chat pill
  drawRoundedRect(out, 836, 155, 50, 10, 5, [156, 163, 175]);

  return out;
}

function isImagePath(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function defaultPreviewPath(outPath: string): string {
  const parsed = path.parse(outPath);
  return path.join(parsed.dir, `${parsed.name}.preview.png`);
}

function hasTransparency(png: Pick<PNG, 'width' | 'height' | 'data'>): boolean {
  for (let i = 3; i < png.data.length; i += 4) {
    if (png.data[i]! < 255) return true;
  }
  return false;
}

function flattenOnWhite(png: PNG): PNG {
  const flat = new PNG({ width: png.width, height: png.height });
  for (let i = 0; i < png.data.length; i += 4) {
    const a = png.data[i + 3]! / 255;
    const inv = 1 - a;
    flat.data[i] = Math.round(png.data[i]! * a + 255 * inv);
    flat.data[i + 1] = Math.round(png.data[i + 1]! * a + 255 * inv);
    flat.data[i + 2] = Math.round(png.data[i + 2]! * a + 255 * inv);
    flat.data[i + 3] = 255;
  }
  return flat;
}

/**
 * End-to-end avatar extraction: extracts frame (if video) via `ffmpeg-static`, auto-centers the
 * character head inside a square crop, exports a crisp Lanczos-scaled 512x512 PNG, writes the
 * circular contact-strip preview, and audits the exported PNG with `analyzeAvatarPng`.
 */
export async function extractAvatar(options: ExtractAvatarOptions): Promise<ExtractAvatarResult> {
  const inputAbs = path.resolve(options.input);
  const outAbs = path.resolve(options.out);
  const frameIndex = Math.max(0, Math.round(options.frame ?? 10));
  const outSize = Math.max(64, Math.round(options.size ?? 512));
  const previewAbs =
    options.previewPath === null
      ? null
      : path.resolve(options.previewPath ?? defaultPreviewPath(outAbs));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-extract-avatar-'));
  try {
    let sourcePngPath: string;
    if (isImagePath(inputAbs) && path.extname(inputAbs).toLowerCase() === '.png') {
      sourcePngPath = inputAbs;
    } else if (isImagePath(inputAbs)) {
      sourcePngPath = path.join(tmpDir, 'source.png');
      await runFfmpeg(['-i', inputAbs, '-vframes', '1', sourcePngPath]);
    } else {
      sourcePngPath = path.join(tmpDir, `frame-${frameIndex}.png`);
      await runFfmpeg([
        '-i',
        inputAbs,
        '-vf',
        `select=eq(n\\,${frameIndex})`,
        '-vsync',
        'vfr',
        '-vframes',
        '1',
        sourcePngPath,
      ]);
    }

    let sourcePng: PNG = PNG.sync.read(await fs.readFile(sourcePngPath));
    let ffmpegInputPath = sourcePngPath;
    if (hasTransparency(sourcePng)) {
      sourcePng = flattenOnWhite(sourcePng);
      ffmpegInputPath = path.join(tmpDir, 'source-white.png');
      await fs.writeFile(ffmpegInputPath, PNG.sync.write(sourcePng));
    }

    const plan = computeAvatarCropPlan(sourcePng, {
      side: options.side,
      region: options.region,
      targetFill: options.targetFill,
      headroom: options.headroom,
      whiteThreshold: options.whiteThreshold,
      alphaThreshold: options.alphaThreshold,
    });

    const { x: cropX, y: cropY, size: cropSize } = plan.crop;
    const padLeft = Math.max(0, -cropX);
    const padTop = Math.max(0, -cropY);
    const padRight = Math.max(0, cropX + cropSize - sourcePng.width);
    const padBottom = Math.max(0, cropY + cropSize - sourcePng.height);
    const needsPad = padLeft > 0 || padTop > 0 || padRight > 0 || padBottom > 0;

    const filters: string[] = [];
    if (needsPad) {
      const paddedW = sourcePng.width + padLeft + padRight;
      const paddedH = sourcePng.height + padTop + padBottom;
      filters.push(`pad=${paddedW}:${paddedH}:${padLeft}:${padTop}:color=white`);
    }
    filters.push(`crop=${cropSize}:${cropSize}:${cropX + padLeft}:${cropY + padTop}`);
    filters.push(`scale=${outSize}:${outSize}:flags=lanczos`);

    await fs.mkdir(path.dirname(outAbs), { recursive: true });
    await runFfmpeg(['-i', ffmpegInputPath, '-vf', filters.join(','), '-vframes', '1', outAbs]);

    const exportedPng = PNG.sync.read(await fs.readFile(outAbs));
    const metrics = analyzeAvatarPng(exportedPng, undefined, {
      whiteThreshold: options.whiteThreshold,
      alphaThreshold: options.alphaThreshold,
    });
    const issues = evaluateAvatarMetrics(metrics, path.basename(outAbs));

    if (previewAbs) {
      await fs.mkdir(path.dirname(previewAbs), { recursive: true });
      const previewPng = renderAvatarPreviewStrip(exportedPng, metrics, issues.length === 0);
      await fs.writeFile(previewAbs, PNG.sync.write(previewPng));
    }

    return {
      input: inputAbs,
      out: outAbs,
      previewPath: previewAbs,
      sourceSize: { width: sourcePng.width, height: sourcePng.height },
      roi: plan.roi,
      head: plan.head,
      crop: plan.crop,
      metrics,
      issues,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function parseRegion(raw: string): PixelRect {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`--region expects x,y,w,h (got "${raw}")`);
  }
  const [x, y, width, height] = parts as [number, number, number, number];
  if (width <= 0 || height <= 0) throw new Error(`--region width and height must be positive (got "${raw}")`);
  return { x, y, width, height };
}

function parseSide(raw: string | undefined): ExtractSide {
  if (!raw || raw === 'full') return 'full';
  if (raw === 'left' || raw === 'right') return raw;
  throw new Error(`--side must be one of full, left, right (got "${raw}")`);
}

function parsePositiveNumber(raw: string | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${flag} expects a positive number (got "${raw}")`);
  return n;
}

async function main(argv: string[]): Promise<number> {
  let values: {
    input?: string;
    out?: string;
    frame?: string;
    side?: string;
    region?: string;
    fill?: string;
    headroom?: string;
    size?: string;
    preview?: string;
    'no-preview'?: boolean;
    'white-threshold'?: string;
    json?: boolean;
    help?: boolean;
  };
  try {
    const parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: false, strict: true });
    values = parsed.values;
  } catch (err) {
    console.error(`${err instanceof Error ? err.message : String(err)}\n\n${USAGE}`);
    return 2;
  }

  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  if (!values.input || !values.out) {
    console.error(`--input and --out are required.\n\n${USAGE}`);
    return 2;
  }

  const frame = values.frame === undefined ? 10 : Number(values.frame);
  if (!Number.isInteger(frame) || frame < 0) {
    console.error(`--frame expects a non-negative integer (got "${values.frame}")`);
    return 2;
  }

  const whiteThreshold =
    values['white-threshold'] === undefined ? undefined : Number(values['white-threshold']);
  if (whiteThreshold !== undefined && (!Number.isFinite(whiteThreshold) || whiteThreshold < 0 || whiteThreshold > 255)) {
    console.error(`--white-threshold expects a number in 0..255 (got "${values['white-threshold']}")`);
    return 2;
  }

  const result = await extractAvatar({
    input: values.input,
    out: values.out,
    frame,
    side: parseSide(values.side),
    region: values.region ? parseRegion(values.region) : undefined,
    targetFill: parsePositiveNumber(values.fill, '--fill'),
    headroom: parsePositiveNumber(values.headroom, '--headroom'),
    size: parsePositiveNumber(values.size, '--size'),
    previewPath: values['no-preview'] ? null : values.preview,
    whiteThreshold,
  });

  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const m = result.metrics;
    const status = result.issues.length === 0 ? 'PASS' : 'WARN';
    console.log(`Extracted avatar [${status}]: ${result.out}`);
    if (result.previewPath) console.log(`Preview strip: ${result.previewPath}`);
    console.log(
      `  Source: ${result.sourceSize.width}x${result.sourceSize.height} · Crop: ${result.crop.size}x${result.crop.size} at (${result.crop.x}, ${result.crop.y})`,
    );
    console.log(
      `  Circle metrics: coverage=${(m.coverage * 100).toFixed(1)}% · center=(${m.centerOfMass.x.toFixed(3)}, ${m.centerOfMass.y.toFixed(3)}) offset=${m.centerOffset.toFixed(3)}`,
    );
    console.log(
      `  Margins: L=${(m.margins.left * 100).toFixed(1)}% R=${(m.margins.right * 100).toFixed(1)}% T=${(m.margins.top * 100).toFixed(1)}% B=${(m.margins.bottom * 100).toFixed(1)}%`,
    );
    for (const issue of result.issues) {
      console.warn(`  [ISSUE] ${issue.code}: ${issue.message}`);
    }
  }

  return result.issues.length === 0 ? 0 : 1;
}

function samePath(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    return realpathSync(path.resolve(a)) === realpathSync(path.resolve(b));
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

if (samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
