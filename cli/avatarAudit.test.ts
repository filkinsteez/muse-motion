import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../src/engine/defaults';
import type { Asset } from '../src/engine/schema';
import { REPO_ROOT } from '../server/render/paths';
import {
  analyzeAvatarPng,
  auditAvatarFile,
  auditProjectAvatars,
  AVATAR_AUDIT_THRESHOLDS,
  collectReferencedAvatarAssets,
  evaluateAvatarMetrics,
  isBackgroundPixel,
} from './avatarAudit';
import { auditAvatars, type PolishFinding } from './polish';

function makePng(
  width: number,
  height: number,
  fill: [number, number, number, number] = [255, 255, 255, 255],
): PNG {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = fill[0];
    png.data[i + 1] = fill[1];
    png.data[i + 2] = fill[2];
    png.data[i + 3] = fill[3];
  }
  return png;
}

function paintCircle(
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

function paintRect(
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

function makeAvatarAsset(id: string, relPath: string): Asset {
  return {
    id,
    kind: 'avatar',
    path: relPath,
    width: 512,
    height: 512,
    source: { type: 'file' },
  };
}

describe('avatarAudit', () => {
  it('treats near-white and transparent pixels as background', () => {
    expect(isBackgroundPixel(255, 255, 255, 255)).toBe(true);
    expect(isBackgroundPixel(246, 245, 244, 255)).toBe(true);
    expect(isBackgroundPixel(20, 20, 20, 0)).toBe(true);
    expect(isBackgroundPixel(238, 224, 200, 255)).toBe(false); // plush cream fur
    expect(isBackgroundPixel(45, 35, 30, 255)).toBe(false);
  });

  it('passes a well-centered bust portrait filling ~80% of the circular mask', () => {
    const png = makePng(256, 256);
    // Centered fluffy head (~81% diameter) + shoulders touching bottom arc
    paintCircle(png, 128, 120, 104, [232, 215, 190, 255]);
    paintRect(png, 24, 176, 208, 80, [180, 115, 130, 255]);

    const metrics = analyzeAvatarPng(png);
    expect(metrics.coverage).toBeGreaterThanOrEqual(0.78);
    expect(metrics.coverage).toBeLessThanOrEqual(0.92);
    expect(metrics.centerOffset).toBeLessThanOrEqual(0.08);
    expect(metrics.horizontalImbalance).toBeLessThanOrEqual(0.04);
    expect(evaluateAvatarMetrics(metrics, 'centered-bust')).toEqual([]);
  });

  it('rejects a tiny centered avatar with low circular coverage', () => {
    const png = makePng(256, 256);
    paintCircle(png, 128, 128, 55, [225, 205, 180, 255]);

    const metrics = analyzeAvatarPng(png);
    expect(metrics.coverage).toBeLessThan(AVATAR_AUDIT_THRESHOLDS.minCoverage);
    const issues = evaluateAvatarMetrics(metrics, 'tiny-avatar');
    expect(issues.map((i) => i.code)).toContain('avatar-low-coverage');
  });

  it('rejects a half-cropped off-center avatar pushed to one side with empty opposite whitespace', () => {
    const png = makePng(256, 256);
    // Subject pushed hard to the left edge (mirroring broken date-night-left.png)
    paintCircle(png, 52, 140, 102, [232, 215, 190, 255]);

    const metrics = analyzeAvatarPng(png);
    expect(metrics.centerOffset).toBeGreaterThan(AVATAR_AUDIT_THRESHOLDS.maxCenterOffset);
    expect(metrics.margins.left).toBeLessThan(0.03);
    expect(metrics.margins.right).toBeGreaterThan(0.25);

    const issues = evaluateAvatarMetrics(metrics, 'half-cropped-left');
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('avatar-off-center');
    expect(codes).toContain('avatar-edge-imbalance');
  });

  it('applies AVATAR_CROPS zoom and focal point inside the inscribed circle', () => {
    const png = makePng(256, 256);
    // Small head perched near (0.5, 0.3) in a tall full-body frame
    paintCircle(png, 128, 76, 52, [232, 215, 190, 255]);

    const uncropped = analyzeAvatarPng(png);
    expect(uncropped.coverage).toBeLessThan(0.4);

    const cropped = analyzeAvatarPng(png, { zoom: 2.1, x: 0.5, y: 0.3 });
    expect(cropped.coverage).toBeGreaterThan(0.7);
    expect(cropped.centerOffset).toBeLessThan(0.05);
    expect(evaluateAvatarMetrics(cropped, 'cropped-head')).toEqual([]);
  });

  it('passes all healthy Rev 3 project avatars (including rebuilt Date Night avatars)', async () => {
    for (const healthyRel of [
      'assets/avatars/date-night-left.png',
      'assets/avatars/date-night-right.png',
      'assets/avatars/pizza-left.png',
      'assets/avatars/pizza-right.png',
      'assets/avatars/plush-cap.png',
      'assets/avatars/plush-sunglasses.png',
      'assets/avatars/ski-left.png',
      'assets/avatars/ski-right.png',
    ]) {
      const res = await auditAvatarFile(path.join(REPO_ROOT, healthyRel), healthyRel, healthyRel);
      expect(res.issues, `Expected ${healthyRel} to pass avatar audit`).toEqual([]);
    }
  });

  it('audits referenced participant + card-mark avatars in cli/polish.ts and ignores unreferenced assets', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-avatar-audit-test-'));
    try {
      const goodPng = makePng(256, 256);
      paintCircle(goodPng, 128, 120, 98, [230, 210, 185, 255]);
      paintRect(goodPng, 32, 185, 192, 71, [140, 170, 210, 255]);
      await fs.writeFile(path.join(tmpDir, 'good.png'), PNG.sync.write(goodPng));

      const badPng = makePng(256, 256);
      paintCircle(badPng, 210, 140, 95, [230, 210, 185, 255]);
      await fs.writeFile(path.join(tmpDir, 'bad-right.png'), PNG.sync.write(badPng));

      const project = createEmptyProject('avatar-audit-proj');
      project.assets.push(
        makeAvatarAsset('av-good', 'good.png'),
        makeAvatarAsset('av-bad', 'bad-right.png'),
        makeAvatarAsset('av-unreferenced', 'missing-unreferenced.png'),
      );
      project.participants = [
        {
          id: 'muse-a',
          kind: 'agent',
          displayName: 'Sara Muse',
          ownerLabel: 'Sara Muse',
          avatar: 'av-good',
          color: { bubbleFill: '#DCEBFF', bubbleText: '#0F1E33', label: '#1E4B8F' },
          sceneAnchors: {},
        },
        {
          id: 'muse-b',
          kind: 'agent',
          displayName: 'Ed Muse',
          ownerLabel: 'Ed Muse',
          avatar: 'av-bad',
          color: { bubbleFill: '#FCE4C8', bubbleText: '#2D1C0B', label: '#8C4A0E' },
          sceneAnchors: {},
        },
      ];

      const refs = collectReferencedAvatarAssets(project);
      expect(refs.map((r) => r.asset.id)).toEqual(['av-good', 'av-bad']);

      const audits = await auditProjectAvatars(project, tmpDir);
      expect(audits).toHaveLength(2);
      expect(audits.find((a) => a.assetId === 'av-good')?.issues).toEqual([]);
      expect(audits.find((a) => a.assetId === 'av-bad')?.issues.length).toBeGreaterThan(0);

      const findings: PolishFinding[] = [];
      await auditAvatars(project, findings, tmpDir);
      expect(findings.length).toBeGreaterThan(0);
      expect(findings.every((f) => f.category === 'avatars' && f.severity === 'error')).toBe(true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
