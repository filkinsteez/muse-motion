import lottie, { type AnimationItem } from 'lottie-web';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useFrameContext } from '../FrameContext';
import { continueRender, delayRender } from '../readiness';
import type { Asset } from '../schema';
import { reportMediaError } from './mediaErrors';

const docCache = new Map<string, Promise<unknown>>();

/** Fetches and parses a Lottie document once per URL; callers clone it because lottie-web mutates its input. */
function loadLottieDoc(src: string): Promise<unknown> {
  let pending = docCache.get(src);
  if (!pending) {
    pending = fetch(src).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<unknown>;
    });
    pending.catch(() => docCache.delete(src));
    docCache.set(src, pending);
  }
  return pending;
}

/**
 * Deterministic Lottie (Bodymovin JSON) player: never autoplays, and seeks to `frame` (in the Lottie's own frames,
 * relative to its in point, fractional allowed) on every render. `frame === null` draws nothing. In render mode the
 * export holds readiness until the animation is built and its first requested frame is drawn.
 */
export function LottieAsset(props: { asset: Asset; frame: number | null; style?: CSSProperties }): JSX.Element {
  const { asset, frame, style } = props;
  const ctx = useFrameContext();
  const containerRef = useRef<HTMLSpanElement>(null);
  const animRef = useRef<AnimationItem | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const [loaded, setLoaded] = useState(false);
  const src = ctx.assetUrl(asset.path);
  const rendering = ctx.mode === 'render';

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || typeof lottie.loadAnimation !== 'function') return;
    const label = `lottie ${asset.id}`;
    const handle = rendering ? delayRender(label) : null;
    let settled = false;
    let disposed = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (handle !== null) continueRender(handle);
    };
    const fail = (reason: string) => {
      if (rendering) reportMediaError({ kind: 'image', label, src });
      console.warn(`[muse] lottie failed to load: ${label} (${src}): ${reason}`);
      finish();
    };
    loadLottieDoc(src).then(
      (doc) => {
        if (disposed) return;
        const anim = lottie.loadAnimation({
          container: el,
          renderer: 'svg',
          loop: false,
          autoplay: false,
          animationData: structuredClone(doc),
          rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: false },
        });
        anim.setSubframe(true);
        animRef.current = anim;
        const onReady = () => {
          if (disposed) return;
          anim.goToAndStop(frameRef.current ?? 0, true);
          setLoaded(true);
          finish();
        };
        anim.addEventListener('data_failed', () => fail('data_failed'));
        if (anim.isLoaded) onReady();
        else anim.addEventListener('DOMLoaded', onReady);
      },
      (err: unknown) => {
        if (!disposed) fail(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      disposed = true;
      animRef.current?.destroy();
      animRef.current = null;
      setLoaded(false);
      finish();
    };
  }, [src, rendering, asset.id]);

  useLayoutEffect(() => {
    if (loaded && frame !== null) animRef.current?.goToAndStop(frame, true);
  }, [frame, loaded]);

  return (
    // A span so the player can sit inline in headline text (<p>) without invalid nesting.
    <span
      ref={containerRef}
      data-muse-lottie={asset.id}
      data-muse-lottie-frame={frame === null ? undefined : frame}
      style={{ display: 'block', ...style, visibility: frame === null ? 'hidden' : undefined }}
    />
  );
}
