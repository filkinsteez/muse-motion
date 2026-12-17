import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import { alphaBounds, lottieLastFrame, parseLottieMeta } from '../../src/engine/lottie.js';
import type { Rect } from '../../src/engine/schema.js';
import { launchBrowser } from '../render/browser.js';

const require = createRequire(import.meta.url);
const LOTTIE_PLAYER = require.resolve('lottie-web/build/player/lottie.min.js');

/**
 * Rasterizes a Lottie frame (default: the last) in headless Chromium with lottie-web's SVG renderer, the same
 * player the compositions use, and returns the drawn content's bounds in canvas px.
 */
export async function measureLottieContentBox(doc: unknown, opts: { frame?: number; renderPx?: number } = {}): Promise<Rect | null> {
  const meta = parseLottieMeta(doc);
  if (!meta) throw new Error('Not a Lottie (Bodymovin) document');
  const scale = (opts.renderPx ?? 2400) / Math.max(meta.width, meta.height);
  const frame = opts.frame ?? lottieLastFrame(meta);
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: Math.ceil(meta.width), height: Math.ceil(meta.height) }, deviceScaleFactor: scale });
    await page.setContent(
      `<html><body style="margin:0;background:transparent"><div id="c" style="width:${meta.width}px;height:${meta.height}px"></div></body></html>`,
    );
    await page.addScriptTag({ path: LOTTIE_PLAYER });
    await page.evaluate(
      ({ data, at }) =>
        new Promise<void>((resolve, reject) => {
          const w = window as unknown as { lottie: { loadAnimation: (o: object) => any } };
          const anim = w.lottie.loadAnimation({
            container: document.getElementById('c'),
            renderer: 'svg',
            loop: false,
            autoplay: false,
            animationData: data,
            rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: false },
          });
          anim.addEventListener('data_failed', () => reject(new Error('lottie data_failed')));
          anim.addEventListener('DOMLoaded', () => {
            anim.goToAndStop(at, true);
            requestAnimationFrame(() => resolve());
          });
        }),
      { data: doc, at: frame },
    );
    const shot = PNG.sync.read(await page.locator('#c').screenshot({ omitBackground: true, type: 'png' }));
    const bounds = alphaBounds(shot.data, shot.width, shot.height);
    if (!bounds) return null;
    const round3 = (v: number) => Math.round(v * 1000) / 1000;
    return {
      x: round3(bounds.x / scale),
      y: round3(bounds.y / scale),
      width: round3(bounds.width / scale),
      height: round3(bounds.height / scale),
    };
  } finally {
    await browser.close();
  }
}
