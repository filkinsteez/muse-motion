import { useLayoutEffect, type RefObject } from 'react';
import { continueRender, delayRender } from '../readiness';
import { reportMediaError, type MediaErrorKind } from './mediaErrors';

/**
 * Holds render readiness until the <img> for `src` is decoded (or fails).
 * In preview mode (`enabled === false`), still requests `el.decode?.()` before first paint so Chromium
 * uses the same downscaling path as exports, without holding render readiness.
 * Failures are reported to mediaErrors; `kind: 'frame-source'` makes the render page fail the frame.
 */
export function useImageReady(
  ref: RefObject<HTMLImageElement | null>,
  src: string | undefined,
  label: string,
  enabled: boolean,
  kind: MediaErrorKind = 'image',
): void {
  // A layout effect registers the hold during the commit, before the render page starts waiting.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!src || !el) return;
    if (!enabled) {
      el.decode?.().catch(() => undefined);
      return;
    }
    const handle = delayRender(label);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      continueRender(handle);
    };
    const fail = () => {
      if (settled) return;
      reportMediaError({ kind, label, src });
      console.warn(`[muse] image failed to load: ${label} (${src})`);
      finish();
    };
    const loaded = () => el.complete && el.naturalWidth > 0;
    if (typeof el.decode === 'function') {
      // decode() resolves once the bitmap can be painted; it can also reject spuriously for a loaded image.
      el.decode().then(finish, () => (loaded() ? finish() : fail()));
    } else if (el.complete) {
      if (loaded()) finish();
      else fail();
    } else {
      el.addEventListener('load', finish, { once: true });
      el.addEventListener('error', fail, { once: true });
    }
    return finish;
  }, [ref, src, label, enabled, kind]);
}
