import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright';
import { runFfmpeg } from '../../../server/media/ffmpeg';
import { launchBrowser } from '../../../server/render/browser';
import { REPO_ROOT } from '../../../server/render/paths';
import { startRenderServer, type RenderServer } from '../../../server/render/viteServer';
import type { VideoHarness } from './dev/VideoFrameHarness';

// Real-browser check of preview-mode VideoFrame sync in Chromium (Safari isn't automated here).
// Run: MUSE_SMOKE=1 npx vitest run src/engine/media/VideoFrame.preview.smoke.test.ts
const enabled = process.env.MUSE_SMOKE === '1';
const FPS = 24;
const at = (frame: number) => (frame + 0.5) / FPS;
// Playwright's Chromium has no H.264 decoder, so the clip is VP9.
const CLIP = path.join(REPO_ROOT, 'cache', 'test', 'videoframe-24fps.webm');

type HarnessGlobal = { __videoHarness: VideoHarness };

describe.skipIf(!enabled)('VideoFrame preview sync in Chromium (MUSE_SMOKE=1)', () => {
  let server: RenderServer;
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    await fs.mkdir(path.dirname(CLIP), { recursive: true });
    await runFfmpeg(['-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=s=320x240:r=${FPS}:d=6`, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '45', '-g', String(FPS), '-pix_fmt', 'yuv420p', CLIP]);
    server = await startRenderServer({ repoRoot: REPO_ROOT });
    browser = await launchBrowser();
    page = await browser.newPage();
    await page.goto(`${server.url}/dev/render-videoframe.html?src=/cache/test/videoframe-24fps.webm&fps=${FPS}`);
    await page.waitForFunction(() => ((globalThis as unknown as HarnessGlobal).__videoHarness?.video()?.readyState ?? 0) >= 1, undefined, { timeout: 30_000 });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await fs.rm(path.dirname(CLIP), { recursive: true, force: true });
  });

  const settledAt = (time: number) =>
    page.waitForFunction(
      (t) => {
        const v = (globalThis as unknown as HarnessGlobal).__videoHarness.video();
        return Boolean(v && v.paused && !v.seeking && Math.abs(v.currentTime - t) < 1e-3);
      },
      time,
      { timeout: 10_000 },
    );

  it('seeks to the middle of the exact frame when paused', async () => {
    await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.setFrame(10));
    await settledAt(at(10));
  });

  it('lands on the last frame after rapid scrubbing', async () => {
    for (let frame = 11; frame <= 40; frame++) {
      await page.evaluate((f) => (globalThis as unknown as HarnessGlobal).__videoHarness.setFrame(f), frame);
    }
    await settledAt(at(40));
  });

  it('plays in step with the editor clock, then snaps to the paused frame', async () => {
    await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.play());
    await page.waitForTimeout(1500);
    const sample = await page.evaluate(() => {
      const h = (globalThis as unknown as HarnessGlobal).__videoHarness;
      const v = h.video()!;
      return { frame: h.frame(), time: v.currentTime, paused: v.paused };
    });
    expect(sample.paused).toBe(false);
    expect(sample.frame).toBeGreaterThan(40 + 24);
    expect(Math.abs(sample.time - at(sample.frame)) * FPS).toBeLessThan(3);

    await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.pause());
    const frame = await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.frame());
    await settledAt(at(frame));
  });

  it('holds the last frame past the end of the clip', async () => {
    await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.setFrame(500));
    const duration = await page.evaluate(() => (globalThis as unknown as HarnessGlobal).__videoHarness.video()!.duration);
    await settledAt(duration - 0.5 / FPS);
  });
});
