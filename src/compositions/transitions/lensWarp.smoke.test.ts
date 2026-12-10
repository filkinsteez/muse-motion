import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { getFormat } from '../../engine/formats';
import { parseProject, type Project } from '../../engine/schema';
import { buildTimeline } from '../../engine/timeline';
import { ensureFrameSources } from '../../../server/media/frames';
import { blendPngs } from '../../../server/render/blend';
import { chromiumLaunchArgs, launchBrowser, renderPageUrl } from '../../../server/render/browser';
import {
  DEFAULT_MOTION_BLUR,
  samplesForFrame,
  shutterBounds,
  shutterSamples,
} from '../../../server/render/motionBlur';
import { REPO_ROOT } from '../../../server/render/paths';
import { startRenderServer, type RenderServer } from '../../../server/render/viteServer';
import { sampleBeatTransition } from './lensWarp';
import { resolveOpticalWarpFilter } from './warpMap';

// Slow (Vite + Chromium): run with MUSE_SMOKE=1 npx vitest run src/compositions/transitions/lensWarp.smoke.test.ts
const enabled = process.env.MUSE_SMOKE === '1';
const OUT_DIR = process.env.MUSE_WARP_QC_DIR || '/tmp/warp-zoom-qc';

async function probeLocalVite(): Promise<string | null> {
  try {
    const res = await fetch('http://localhost:5173/render.html', { signal: AbortSignal.timeout(1500) });
    if (res.ok) return 'http://localhost:5173';
  } catch {
    // No dev server listening.
  }
  return null;
}

function cornerStats(buf: Buffer): { width: number; height: number; corners: [number, number, number][] } {
  const png = PNG.sync.read(buf);
  const pts: [number, number][] = [
    [4, 4],
    [png.width - 5, 4],
    [4, png.height - 5],
    [png.width - 5, png.height - 5],
  ];
  const corners = pts.map(([x, y]): [number, number, number] => {
    const i = (y * png.width + x) * 4;
    return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
  });
  return { width: png.width, height: png.height, corners };
}

async function launchQcBrowser(): Promise<Browser> {
  try {
    return await launchBrowser();
  } catch {
    return chromium.launch({
      headless: true,
      channel: 'chrome',
      args: chromiumLaunchArgs(),
    });
  }
}

describe.skipIf(!enabled)('lens-warp Chromium visual QC (MUSE_SMOKE=1)', () => {
  it(
    'renders crisp Optics-Compensation warp zoom across Phone3D, SceneBeat, CardBeat, and 180° motion blur with zero black borders or console errors',
    async () => {
      await fs.mkdir(OUT_DIR, { recursive: true });

      const raw = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'projects/family-date-night.muse.json'), 'utf8'));
      const project: Project = parseProject(raw);

      // Inject lens-warp transitions strictly in memory (never mutates projects/*.muse.json).
      project.beats[0]!.outTransition = {
        kind: 'lens-warp',
        direction: 'in',
        durationFrames: 12,
        zoom: 2.05,
        warp: 0.8,
      };
      project.beats[1]!.inTransition = {
        kind: 'lens-warp',
        direction: 'in',
        durationFrames: 10,
        zoom: 1.62,
        warp: 0.8,
      };
      project.beats[1]!.outTransition = {
        kind: 'lens-warp',
        direction: 'out',
        durationFrames: 10,
        zoom: 1.55,
        warp: 0.8,
      };
      project.beats[2]!.inTransition = {
        kind: 'lens-warp',
        direction: 'out',
        durationFrames: 12,
        zoom: 1.95,
        warp: 0.8,
      };
      project.beats[3]!.outTransition = {
        kind: 'lens-warp',
        direction: 'in',
        durationFrames: 10,
        zoom: 1.85,
        warp: 0.85,
      };

      const format = getFormat('16x9');
      const timeline = buildTimeline(project);
      const captureFrames = [100, 118, 121, 322, 325, 509];
      const frameSources = await ensureFrameSources(project, {
        repoRoot: REPO_ROOT,
        formats: [format],
        frameRange: [0, timeline.durationFrames],
        frames: captureFrames,
        layers: ['combined'],
        locales: ['en-US'],
      });

      let server: RenderServer | undefined;
      let baseUrl = await probeLocalVite();
      if (!baseUrl) {
        server = await startRenderServer({ repoRoot: REPO_ROOT });
        baseUrl = server.url;
      }

      const browser = await launchQcBrowser();
      const consoleErrors: string[] = [];

      try {
        const context = await browser.newContext({
          viewport: { width: format.width, height: format.height },
          deviceScaleFactor: 1,
          colorScheme: 'light',
        });

        await context.route('**/__warp_qc_project.json', (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(project) }),
        );
        await context.route('**/__warp_qc_frameSources.json', (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(frameSources) }),
        );

        const page = await context.newPage();
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

        const url = renderPageUrl(baseUrl, {
          project: '/__warp_qc_project.json',
          format: '16x9',
          layer: 'combined',
          locale: 'en-US',
          frameSources: '/__warp_qc_frameSources.json',
        });

        await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
        await page.waitForFunction(
          () => typeof (window as unknown as { __museRender?: { init: unknown } }).__museRender?.init === 'function',
        );
        await page.evaluate(() =>
          (window as unknown as { __museRender: { init(): Promise<unknown> } }).__museRender.init(),
        );

        const setFrame = async (f: number) => {
          await page.evaluate(
            (n) => (window as unknown as { __museRender: { setFrame(t: number): Promise<void> } }).__museRender.setFrame(n),
            f,
          );
        };

        const shots: { frame: number; file: string; expectWarp: boolean }[] = [
          { frame: 100, file: '01-phone-settled.png', expectWarp: false },
          { frame: 118, file: '02-phone-dive-in-warp.png', expectWarp: true },
          { frame: 121, file: '03-scene-dive-in-warp.png', expectWarp: true },
          { frame: 325, file: '04-phone-pull-out-barrel.png', expectWarp: true },
          { frame: 509, file: '05-card-dive-in-warp.png', expectWarp: true },
        ];

        for (const s of shots) {
          await setFrame(s.frame);
          const buf = await page.screenshot({ type: 'png' });
          await fs.writeFile(path.join(OUT_DIR, s.file), buf);

          const stats = cornerStats(buf);
          expect(stats.width).toBe(1920);
          expect(stats.height).toBe(1080);
          // Every studio frame corner must remain bright white (zero black borders/clipping!).
          for (const [r, g, b] of stats.corners) {
            expect(r).toBeGreaterThan(240);
            expect(g).toBeGreaterThan(240);
            expect(b).toBeGreaterThan(240);
          }

          const warpAttr = await page.evaluate(() =>
            document.querySelector('[data-muse-transition]')?.getAttribute('data-muse-transition-warp') ?? null,
          );
          if (s.expectWarp) expect(warpAttr).toBe('lens-warp');
          else expect(warpAttr).toBeNull();
        }

        // Capture a true 180° motion-blurred blended export frame at peak Phone3D dive-in (frame 118).
        const bounds118 = shutterBounds(timeline, 118, 'combined');
        const count118 = samplesForFrame(project, timeline, 118, 'combined', format, DEFAULT_MOTION_BLUR, bounds118);
        expect(count118).toBeGreaterThan(7);
        const subSamples = shutterSamples(118, { samples: count118, shutterAngle: 180 }, bounds118);
        const subPngs: Buffer[] = [];
        for (const sub of subSamples) {
          await setFrame(sub.time);
          subPngs.push(await page.screenshot({ type: 'png' }));
        }
        const blended = blendPngs(subPngs, {
          weights: subSamples.map((s) => s.weight),
          opaque: true,
        });
        await fs.writeFile(path.join(OUT_DIR, '06-phone-dive-in-180deg-blur.png'), blended);
        for (const [r, g, b] of cornerStats(blended).corners) {
          expect(r).toBeGreaterThan(240);
          expect(g).toBeGreaterThan(240);
          expect(b).toBeGreaterThan(240);
        }

        // Render diagnostic geometric grid comparing unwarped vs Dive-in vs Barrel Pull-out in Chromium.
        const diagPage = await context.newPage();
        await diagPage.setViewportSize({ width: 1280, height: 720 });
        const sampleIn = sampleBeatTransition(
          {
            durationFrames: 48,
            outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 1.45, warp: 0.85 },
          },
          48,
          48,
        );
        const sampleOut = sampleBeatTransition(
          {
            durationFrames: 48,
            inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 10, zoom: 1.45, warp: 0.85 },
          },
          0,
          48,
        );
        const specIn = resolveOpticalWarpFilter({ sample: sampleIn, width: 640, height: 360, opaque: true })!;
        const specOut = resolveOpticalWarpFilter({ sample: sampleOut, width: 640, height: 360, opaque: true })!;

        const gridSvg = `
          <svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
            <rect width="640" height="360" fill="#ffffff" />
            ${Array.from({ length: 17 }, (_, i) => `<line x1="${i * 40}" y1="0" x2="${i * 40}" y2="360" stroke="${i === 8 ? '#e11d48' : '#1d4ed8'}" stroke-width="${i === 8 ? 3 : 2}" />`).join('')}
            ${Array.from({ length: 10 }, (_, j) => `<line x1="0" y1="${j * 40}" x2="640" y2="${j * 40}" stroke="#1d4ed8" stroke-width="2" />`).join('')}
            <line x1="0" y1="180" x2="640" y2="180" stroke="#e11d48" stroke-width="3" />
            <circle cx="320" cy="180" r="90" fill="none" stroke="#111827" stroke-width="3" />
            <rect x="60" y="40" width="520" height="280" rx="18" fill="none" stroke="#111827" stroke-width="4" />
          </svg>
        `;

        const renderPanel = (id: string, title: string, spec: typeof specIn | null) => `
          <div style="position:relative;width:640px;height:360px;overflow:hidden;background:#ffffff;border:1px solid #cbd5e1;box-sizing:border-box;">
            <div style="position:absolute;left:0;top:0;width:640px;height:360px;overflow:hidden;background:#ffffff;${spec ? `filter:url(#${id});` : ''}">
              <div style="position:absolute;inset:0;transform:${spec ? `scale(${spec.preScale})` : 'none'};transform-origin:50% 50%;">
                ${gridSvg}
              </div>
            </div>
            <div style="position:absolute;left:12px;top:10px;background:rgba(15,23,42,0.85);color:#fff;font:600 14px/1.3 -apple-system,sans-serif;padding:5px 10px;border-radius:6px;">
              ${title}
            </div>
            ${
              spec
                ? `<svg style="position:absolute;width:0;height:0;overflow:hidden;">
                    <defs>
                  <filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="640" height="360" color-interpolation-filters="sRGB">
                    <feImage href="${spec.map.dataUrl}" x="0" y="0" width="640" height="360" preserveAspectRatio="none" result="dispMap" />
                    <feOffset in="SourceGraphic" dx="${spec.neutralOffsetPx}" dy="${spec.neutralOffsetPx}" result="srcShifted" />
                    ${
                      spec.useChromaticAb
                        ? `<feDisplacementMap in="srcShifted" in2="dispMap" scale="${spec.feScaleR}" xChannelSelector="R" yChannelSelector="G" result="wR" />
                           <feColorMatrix in="wR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="cR" />
                           <feDisplacementMap in="srcShifted" in2="dispMap" scale="${spec.feScale}" xChannelSelector="R" yChannelSelector="G" result="wG" />
                           <feColorMatrix in="wG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="cG" />
                           <feDisplacementMap in="srcShifted" in2="dispMap" scale="${spec.feScaleB}" xChannelSelector="R" yChannelSelector="G" result="wB" />
                           <feColorMatrix in="wB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cB" />
                           <feComposite in="cR" in2="cG" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="cRG" />
                           <feComposite in="cRG" in2="cB" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />`
                        : `<feDisplacementMap in="srcShifted" in2="dispMap" scale="${spec.feScale}" xChannelSelector="R" yChannelSelector="G" />`
                    }
                  </filter>
                    </defs>
                  </svg>`
                : ''
            }
          </div>
        `;

        await diagPage.setContent(`
          <!doctype html>
          <html>
            <body style="margin:0;display:grid;grid-template-columns:640px 640px;grid-template-rows:360px 360px;background:#0f172a;">
              ${renderPanel('none', 'Reference Grid (Unwarped)', null)}
              ${renderPanel('warp-in', 'Dive In · Reverse Lens Distortion (85% warp, 1.45×)', specIn)}
              ${renderPanel('warp-out', 'Pull Out · Barrel Lens Distortion (85% warp, 1.45×)', specOut)}
              <div style="width:640px;height:360px;display:flex;align-items:center;justify-content:center;color:#e2e8f0;font:500 16px/1.6 -apple-system,sans-serif;padding:28px;box-sizing:border-box;">
                <div>
                  <div style="font-weight:700;font-size:20px;margin-bottom:8px;">Optics-Compensation Warp Zoom QC</div>
                  <div>• Red crosshair anchored at exact (320, 180)</div>
                  <div>• Dive In bows straight edges outward (pincushion)</div>
                  <div>• Pull Out bows straight edges inward (barrel)</div>
                  <div>• Subtle spectral CA on outer corners, crisp center</div>
                  <div>• Zero black corners or clipping borders</div>
                </div>
              </div>
            </body>
          </html>
        `);
        await diagPage.waitForTimeout(250);
        const diagBuf = await diagPage.screenshot({ type: 'png' });
        await fs.writeFile(path.join(OUT_DIR, '07-grid-diagnostic.png'), diagBuf);

        await context.close();
        expect(consoleErrors).toEqual([]);
      } finally {
        await browser.close();
        await server?.close();
      }
    },
    120_000,
  );
});
