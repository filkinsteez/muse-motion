// Pure Lottie (Bodymovin JSON) helpers shared by the player, the asset importer, and validation.

export interface LottieMeta {
  width: number;
  height: number;
  /** The animation's own frame rate (`fr`). */
  fps: number;
  /** Playable frames (`op - ip`) at `fps`. */
  frameCount: number;
  durationSec: number;
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Reads canvas size, frame rate, and duration from a parsed Bodymovin document, or null when it isn't one. */
export function parseLottieMeta(doc: unknown): LottieMeta | null {
  if (!doc || typeof doc !== 'object') return null;
  const d = doc as Record<string, unknown>;
  const ip = typeof d.ip === 'number' && Number.isFinite(d.ip) ? d.ip : 0;
  if (!finitePositive(d.w) || !finitePositive(d.h) || !finitePositive(d.fr) || typeof d.op !== 'number') return null;
  if (!Array.isArray(d.layers)) return null;
  const frameCount = Math.round((d.op - ip) * 1000) / 1000;
  if (!(frameCount > 0)) return null;
  return {
    width: d.w,
    height: d.h,
    fps: d.fr,
    frameCount: Math.max(1, Math.round(frameCount)),
    durationSec: Math.round((frameCount / d.fr) * 10000) / 10000,
  };
}

/** Last drawable Lottie frame relative to its in point (layers end before `op`). */
export function lottieLastFrame(asset: { frameCount?: number }): number {
  return Math.max(0, (asset.frameCount ?? 1) - 1);
}

/**
 * Maps a (fractional) composition frame to the Lottie's own frame clock, relative to its in point: frame 0 at
 * `startFrame`, advancing at `lottieFps / compFps` Lottie frames per composition frame, then holding the last frame.
 * Returns null before `startFrame` (nothing drawn yet).
 */
export function lottieFrameAt(
  compFrame: number,
  startFrame: number,
  compFps: number,
  asset: { fps?: number; frameCount?: number },
): number | null {
  const elapsed = compFrame - startFrame;
  if (elapsed < -1e-6) return null;
  const lottieFps = asset.fps && asset.fps > 0 ? asset.fps : compFps;
  const local = (Math.max(0, elapsed) * lottieFps) / (compFps > 0 ? compFps : 24);
  return Math.min(lottieLastFrame(asset), Math.round(local * 1000) / 1000);
}

/** Bounds (px) of pixels with alpha above `threshold` in straight RGBA pixel data, or null when nothing is drawn. */
export function alphaBounds(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 8,
): { x: number; y: number; width: number; height: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! <= threshold) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Composition frames from `startFrame` until the Lottie reaches its held last frame. */
export function lottieCompFrames(compFps: number, asset: { fps?: number; frameCount?: number }): number {
  const lottieFps = asset.fps && asset.fps > 0 ? asset.fps : compFps;
  return (lottieLastFrame(asset) * compFps) / lottieFps;
}
