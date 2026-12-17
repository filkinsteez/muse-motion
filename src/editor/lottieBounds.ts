import lottie from 'lottie-web';
import { alphaBounds, lottieLastFrame, parseLottieMeta } from '../engine/lottie';
import type { Asset, Rect } from '../engine/schema';
import { assetUrl } from './api';

/**
 * Measures a Lottie's drawn bounds on its last frame (canvas px) by rasterizing lottie-web's SVG output, so a padded
 * canvas lays out inline by its visible content. Returns null when nothing is drawn or the file can't be played.
 */
export async function measureLottieContentBox(asset: Asset, renderPx = 1600): Promise<Rect | null> {
  const doc: unknown = await fetch(assetUrl(asset.path)).then((r) => (r.ok ? r.json() : null));
  const meta = parseLottieMeta(doc);
  if (!meta || typeof lottie.loadAnimation !== 'function') return null;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-100000px;top:0;width:${meta.width}px;height:${meta.height}px;pointer-events:none`;
  document.body.appendChild(host);
  const anim = lottie.loadAnimation({ container: host, renderer: 'svg', loop: false, autoplay: false, animationData: doc });
  try {
    await new Promise<void>((resolve, reject) => {
      if (anim.isLoaded) resolve();
      anim.addEventListener('DOMLoaded', () => resolve());
      anim.addEventListener('data_failed', () => reject(new Error('Lottie data failed to load')));
    });
    anim.goToAndStop(lottieLastFrame(meta), true);
    const svg = host.querySelector('svg');
    if (!svg) return null;
    const scale = renderPx / Math.max(meta.width, meta.height);
    const w = Math.round(meta.width * scale);
    const h = Math.round(meta.height * scale);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    clone.style.width = `${w}px`;
    clone.style.height = `${h}px`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const bounds = alphaBounds(ctx.getImageData(0, 0, w, h).data, w, h);
    if (!bounds) return null;
    const round3 = (v: number) => Math.round(v * 1000) / 1000;
    return { x: round3(bounds.x / scale), y: round3(bounds.y / scale), width: round3(bounds.width / scale), height: round3(bounds.height / scale) };
  } finally {
    anim.destroy();
    host.remove();
  }
}
