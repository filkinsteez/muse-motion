import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { afterAll, describe, expect, it } from 'vitest';
import type { RenderProgress } from '../../src/engine/contracts';
import { parseProject } from '../../src/engine/schema';
import { buildTimeline } from '../../src/engine/timeline';
import { runFfprobeJson } from '../media/ffmpeg';
import { pngAlphaStats } from './images';
import type { RenderManifest } from './manifest';
import { REPO_ROOT } from './paths';
import { runRenderJob } from './renderJob';

// Slow (Vite + Chromium + ffmpeg): run with MUSE_SMOKE=1 npx vitest run server/render/render.smoke.test.ts
const enabled = process.env.MUSE_SMOKE === '1';
const FIXTURE = 'projects/parents-school-pickup.muse.json';
const fixtureTimeline = buildTimeline(parseProject(JSON.parse(readFileSync(path.join(REPO_ROOT, FIXTURE), 'utf8'))));
const CUT = fixtureTimeline.beats.find((b) => b.beat.id === 'agents-scene')!.start;
// Spans the cut from the request phone beat into the agents scene.
const RANGE: [number, number] = [CUT - 12, CUT + 16];
const BEFORE_CUT = CUT - 6;
const AFTER_CUT = CUT + 4;
const LAST_FRAME = RANGE[1] - 1;
const pad6 = (f: number) => String(f).padStart(6, '0');

describe.skipIf(!enabled)('render smoke (MUSE_SMOKE=1)', () => {
  const tempDirs: string[] = [];

  afterAll(async () => {
    await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  async function framesIn(dir: string): Promise<string[]> {
    return (await fs.readdir(dir)).filter((f) => f.endsWith('.png')).sort();
  }

  it('renders 9x16 phone + bubbles overlays with clean alpha and matching counts', async () => {
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-render-smoke-'));
    tempDirs.push(outDir);
    const phases = new Set<RenderProgress['phase']>();
    const result = await runRenderJob(
      {
        projectPath: FIXTURE,
        formats: ['9x16'],
        layers: ['phone', 'bubbles'],
        locales: ['en-US'],
        outputs: { pngSequence: true, prores: true, mp4: false, stills: [BEFORE_CUT] },
        frameRange: RANGE,
        outDir,
        concurrency: 2,
      },
      (p) => phases.add(p.phase),
    );

    expect(result.outputDir).toBe(outDir);
    expect(result.manifests).toHaveLength(2);
    expect([...phases]).toEqual(expect.arrayContaining(['preparing', 'capturing', 'encoding', 'done']));
    const count = RANGE[1] - RANGE[0];

    for (const layer of ['phone', 'bubbles'] as const) {
      const name = `parents-school-pickup_${layer}_9x16_24fps_en-US`;
      const dir = path.join(outDir, name);
      const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')) as RenderManifest;
      expect(manifest).toMatchObject({ layer, fps: 24, locale: 'en-US', frameCount: count, startFrame: RANGE[0], alpha: true });
      expect(manifest.format).toMatchObject({ id: '9x16', width: 1080, height: 1920 });
      expect(manifest.project.sha256).toMatch(/^[0-9a-f]{64}$/);

      const frames = await framesIn(path.join(dir, 'frames'));
      expect(frames).toHaveLength(count);
      expect(frames[0]).toBe(`${name}_${pad6(RANGE[0])}.png`);

      for (const file of frames) {
        const stats = pngAlphaStats(await fs.readFile(path.join(dir, 'frames', file)));
        expect(stats.width).toBe(1080);
        expect(stats.height).toBe(1920);
        if (layer === 'bubbles') {
          expect(stats.corners).toEqual([0, 0, 0, 0]);
        } else {
          // Zoomed punch-in phone may fill top corners; bottom corners stay transparent.
          expect(stats.corners.slice(2)).toEqual([0, 0]);
        }
      }

      const probe = await runFfprobeJson(['-count_frames', '-show_streams', '-show_format', path.join(dir, `${name}.mov`)]);
      const video = probe.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
      expect(video.codec_name).toBe('prores');
      expect(video.profile).toBe('4444');
      // Encoded from yuva444p10le; FFmpeg 4.4+ decoders report every ProRes 4444 stream as 12-bit.
      expect(video.pix_fmt).toMatch(/^yuva444p1[02]le$/);
      expect(Number(video.nb_read_frames)).toBe(count);
      expect(Number(probe.format.duration)).toBeCloseTo(count / 24, 2);

      await fs.access(path.join(dir, 'stills', `${name}_${pad6(BEFORE_CUT)}.png`));
    }

    // The phone is visible on the request screen before the cut and gone after it.
    const phoneFrames = path.join(outDir, 'parents-school-pickup_phone_9x16_24fps_en-US', 'frames');
    const beforeCut = pngAlphaStats(await fs.readFile(path.join(phoneFrames, `parents-school-pickup_phone_9x16_24fps_en-US_${pad6(BEFORE_CUT)}.png`)));
    expect(beforeCut.opaque).toBeGreaterThan(100_000);
    const afterCut = pngAlphaStats(await fs.readFile(path.join(phoneFrames, `parents-school-pickup_phone_9x16_24fps_en-US_${pad6(AFTER_CUT)}.png`)));
    expect(afterCut.nonTransparent).toBe(0);

    // The first bubble ("Can Dan cover…", in at 5) is up by the end of the range; nothing shows before the cut.
    const bubbleFrames = path.join(outDir, 'parents-school-pickup_bubbles_9x16_24fps_en-US', 'frames');
    const bubbleBefore = pngAlphaStats(await fs.readFile(path.join(bubbleFrames, `parents-school-pickup_bubbles_9x16_24fps_en-US_${pad6(BEFORE_CUT)}.png`)));
    expect(bubbleBefore.nonTransparent).toBe(0);
    const bubbleAfter = pngAlphaStats(await fs.readFile(path.join(bubbleFrames, `parents-school-pickup_bubbles_9x16_24fps_en-US_${pad6(LAST_FRAME)}.png`)));
    expect(bubbleAfter.nonTransparent).toBeGreaterThan(1_000);
  }, 300_000);

  it('renders a combined H.264 clip with stills', async () => {
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-render-smoke-'));
    tempDirs.push(outDir);
    const result = await runRenderJob(
      {
        projectPath: path.join(REPO_ROOT, FIXTURE),
        formats: ['16x9'],
        layers: ['combined'],
        locales: ['en-US'],
        outputs: { pngSequence: true, prores: true, mp4: true, stills: [AFTER_CUT] },
        frameRange: [CUT, CUT + 24],
        outDir,
        concurrency: 2,
      },
      () => undefined,
    );
    const dir = path.join(outDir, 'parents-school-pickup_combined_16x9_24fps_en-US');
    const probe = await runFfprobeJson(['-show_streams', '-show_format', path.join(dir, 'parents-school-pickup_combined_16x9_24fps_en-US.mp4')]);
    const video = probe.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width: 1920, height: 1080 });
    expect(Number(video.nb_frames)).toBe(24);
    expect(probe.streams.some((s: { codec_type: string }) => s.codec_type === 'audio')).toBe(false);
    // Combined temp frames are deleted after encoding; the still is a PNG.
    await expect(fs.access(path.join(dir, 'frames'))).rejects.toThrow();
    const still = pngAlphaStats(await fs.readFile(path.join(dir, 'stills', `parents-school-pickup_combined_16x9_24fps_en-US_${pad6(AFTER_CUT)}.png`)));
    expect(still.corners).toEqual([255, 255, 255, 255]);
    expect(result.outputs.some((o) => o.endsWith('.mp4'))).toBe(true);
  }, 300_000);

  it('adds a REVIEW ONLY copy of the combined 9x16 output with platform UI burned in', async () => {
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-render-smoke-'));
    tempDirs.push(outDir);
    const reviewPhases = new Set<RenderProgress['phase']>();
    const result = await runRenderJob(
      {
        projectPath: FIXTURE,
        formats: ['9x16'],
        layers: ['combined'],
        locales: ['en-US'],
        outputs: { pngSequence: false, prores: false, mp4: true, stills: [AFTER_CUT] },
        frameRange: [CUT, CUT + 12],
        outDir,
        concurrency: 2,
        reviewOverlays: ['tiktok'],
      },
      (p) => {
        if (p.review === 'tiktok') reviewPhases.add(p.phase);
      },
    );
    const name = 'parents-school-pickup_combined_9x16_24fps_en-US';
    const dir = path.join(outDir, name);
    const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')) as RenderManifest;
    expect(manifest.outputs.mp4).toBe(`${name}.mp4`);
    expect(manifest.review).toMatchObject({
      reviewOnly: true,
      deliverable: false,
      copies: [{ platform: 'tiktok', mp4: `${name}_REVIEW-tiktok.mp4`, stills: [`stills/${name}_REVIEW-tiktok_${pad6(AFTER_CUT)}.png`] }],
    });
    expect([...reviewPhases]).toEqual(expect.arrayContaining(['capturing', 'encoding']));
    expect(result.outputs).toContain(path.join(dir, `${name}_REVIEW-tiktok.mp4`));

    const probe = await runFfprobeJson(['-show_streams', path.join(dir, `${name}_REVIEW-tiktok.mp4`)]);
    const video = probe.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width: 1080, height: 1920 });
    expect(Number(video.nb_frames)).toBe(12);

    // Same frame, so the copies match except where the overlay draws: here the action column vs. mid-frame.
    // White icons over the white plate mostly show through their shadows, hence the modest count.
    const clean = PNG.sync.read(await fs.readFile(path.join(dir, 'stills', `${name}_${pad6(AFTER_CUT)}.png`)));
    const review = PNG.sync.read(await fs.readFile(path.join(dir, 'stills', `${name}_REVIEW-tiktok_${pad6(AFTER_CUT)}.png`)));
    const changed = (x0: number, y0: number, x1: number, y1: number) => {
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * clean.width + x) * 4;
          if (Math.abs(clean.data[i]! - review.data[i]!) + Math.abs(clean.data[i + 1]! - review.data[i + 1]!) + Math.abs(clean.data[i + 2]! - review.data[i + 2]!) > 24) n++;
        }
      }
      return n;
    };
    expect(changed(940, 1140, 1050, 1230)).toBeGreaterThan(500);
    expect(changed(300, 700, 700, 1000)).toBe(0);
  }, 300_000);
});
