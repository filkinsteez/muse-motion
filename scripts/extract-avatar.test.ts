import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { analyzeAvatarPng, evaluateAvatarMetrics } from '../cli/avatarAudit';
import {
  computeAvatarCropPlan,
  detectHeadBounds,
  extractAvatar,
  renderAvatarPreviewStrip,
  resolveSearchRoi,
} from './extract-avatar';

function makeCanvas(
  width: number,
  height: number,
  bg: [number, number, number, number] = [255, 255, 255, 255],
): PNG {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = bg[0];
    png.data[i + 1] = bg[1];
    png.data[i + 2] = bg[2];
    png.data[i + 3] = bg[3];
  }
  return png;
}

function drawCircle(
  png: PNG,
  cx: number,
  cy: number,
  radius: number,
  color: [number, number, number, number],
): void {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(png.width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(png.height - 1, Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (Math.hypot(x - cx, y - cy) <= radius) {
        const idx = (y * png.width + x) * 4;
        png.data[idx] = color[0];
        png.data[idx + 1] = color[1];
        png.data[idx + 2] = color[2];
        png.data[idx + 3] = color[3];
      }
    }
  }
}

function drawRect(
  png: PNG,
  x: number,
  y: number,
  w: number,
  h: number,
  color: [number, number, number, number],
): void {
  const x0 = Math.max(0, Math.floor(x));
  const x1 = Math.min(png.width - 1, Math.ceil(x + w));
  const y0 = Math.max(0, Math.floor(y));
  const y1 = Math.min(png.height - 1, Math.ceil(y + h));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const idx = (py * png.width + px) * 4;
      png.data[idx] = color[0];
      png.data[idx + 1] = color[1];
      png.data[idx + 2] = color[2];
      png.data[idx + 3] = color[3];
    }
  }
}

/** Draws a simplified plush character (round head + eyes + shoulders + optional white headband). */
function drawSyntheticPlush(
  png: PNG,
  cx: number,
  headCy: number,
  headRadius: number,
  opts: { bodyColor?: [number, number, number, number]; whiteHeadband?: boolean } = {},
): void {
  // Shoulders / torso below head
  const bodyColor = opts.bodyColor ?? [190, 120, 135, 255];
  drawRect(png, cx - headRadius * 1.15, headCy + headRadius * 0.72, headRadius * 2.3, headRadius * 1.4, bodyColor);
  // Round plush head
  drawCircle(png, cx, headCy, headRadius, [234, 218, 194, 255]);
  // Optional pure-white headband across upper forehead (like ja-right hachimaki)
  if (opts.whiteHeadband) {
    drawRect(png, cx - headRadius * 0.78, headCy - headRadius * 0.55, headRadius * 1.56, headRadius * 0.16, [252, 252, 252, 255]);
  }
  // Bead eyes
  drawCircle(png, cx - headRadius * 0.3, headCy + headRadius * 0.05, headRadius * 0.09, [20, 18, 18, 255]);
  drawCircle(png, cx + headRadius * 0.3, headCy + headRadius * 0.05, headRadius * 0.09, [20, 18, 18, 255]);
}

describe('extract-avatar', () => {
  it('resolves side presets and normalized/pixel custom regions cleanly', () => {
    expect(resolveSearchRoi(1920, 1080, 'full')).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(resolveSearchRoi(1920, 1080, 'left')).toEqual({ x: 0, y: 0, width: 960, height: 842 });
    expect(resolveSearchRoi(1920, 1080, 'right')).toEqual({ x: 960, y: 0, width: 960, height: 842 });
    expect(resolveSearchRoi(1000, 1000, 'full', { x: 0.1, y: 0.2, width: 0.5, height: 0.4 })).toEqual({
      x: 100,
      y: 200,
      width: 500,
      height: 400,
    });
    expect(resolveSearchRoi(1000, 1000, 'full', { x: 50, y: 80, width: 300, height: 240 })).toEqual({
      x: 50,
      y: 80,
      width: 300,
      height: 240,
    });
  });

  it('auto-detects and centers left and right characters in a 2-character co-working scene with desk', () => {
    const scene = makeCanvas(960, 540);
    // Wide wooden desk spanning across both characters below their heads
    drawRect(scene, 90, 380, 780, 140, [186, 132, 86, 255]);
    drawSyntheticPlush(scene, 290, 210, 92, { bodyColor: [185, 118, 130, 255] });
    drawSyntheticPlush(scene, 670, 215, 88, { bodyColor: [75, 65, 60, 255], whiteHeadband: true });

    const leftPlan = computeAvatarCropPlan(scene, { side: 'left' });
    expect(Math.abs(leftPlan.head.centerX - 290)).toBeLessThan(12);
    expect(leftPlan.estimatedMetrics.coverage).toBeGreaterThanOrEqual(0.74);
    expect(leftPlan.estimatedMetrics.coverage).toBeLessThanOrEqual(0.9);
    expect(evaluateAvatarMetrics(leftPlan.estimatedMetrics, 'left-plan')).toEqual([]);

    const rightPlan = computeAvatarCropPlan(scene, { side: 'right' });
    expect(Math.abs(rightPlan.head.centerX - 670)).toBeLessThan(12);
    expect(rightPlan.estimatedMetrics.coverage).toBeGreaterThanOrEqual(0.74);
    expect(rightPlan.estimatedMetrics.coverage).toBeLessThanOrEqual(0.9);
    expect(evaluateAvatarMetrics(rightPlan.estimatedMetrics, 'right-plan')).toEqual([]);
  });

  it('throws a clear error when ROI contains only white background', () => {
    const blank = makeCanvas(320, 320);
    expect(() => detectHeadBounds(blank, { x: 0, y: 0, width: 320, height: 320 })).toThrow(
      /No non-white foreground detected/,
    );
  });

  it('exports a 512x512 auto-centered PNG and circular contact-strip preview via ffmpeg-static', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-extract-avatar-test-'));
    try {
      // Off-center character on transparent background to verify both alpha flattening and centering
      const source = makeCanvas(800, 800, [0, 0, 0, 0]);
      drawSyntheticPlush(source, 250, 280, 120, { bodyColor: [90, 135, 185, 255] });
      const inputPath = path.join(tmpDir, 'source.png');
      const outPath = path.join(tmpDir, 'avatar.png');
      const previewPath = path.join(tmpDir, 'avatar.preview.png');
      await fs.writeFile(inputPath, PNG.sync.write(source));

      const result = await extractAvatar({
        input: inputPath,
        out: outPath,
        previewPath,
        side: 'full',
      });

      expect(result.issues).toEqual([]);
      expect(result.metrics.coverage).toBeGreaterThanOrEqual(0.74);
      expect(result.metrics.centerOffset).toBeLessThanOrEqual(0.12);

      const exported = PNG.sync.read(await fs.readFile(outPath));
      expect(exported.width).toBe(512);
      expect(exported.height).toBe(512);
      expect(evaluateAvatarMetrics(analyzeAvatarPng(exported), 'exported')).toEqual([]);

      const preview = PNG.sync.read(await fs.readFile(previewPath));
      expect(preview.width).toBe(928);
      expect(preview.height).toBe(320);

      // Direct unit check on preview strip helper
      const directPreview = renderAvatarPreviewStrip(exported, result.metrics, true);
      expect(directPreview.width).toBe(928);
      expect(directPreview.height).toBe(320);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
