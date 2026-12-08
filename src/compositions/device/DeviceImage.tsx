import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { useFrameContext } from '../../engine/FrameContext';
import { continueRender, delayRender } from '../../engine/readiness';

/** Plain image that holds render readiness until it has loaded and decoded (or failed). */
export function DeviceImage({ src, style }: { src: string; style: CSSProperties }) {
  const { mode } = useFrameContext();
  const ref = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const img = ref.current;
    if (mode !== 'render' || !img) return;
    const handle = delayRender(`device image ${src}`);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      continueRender(handle);
    };
    const decode = () => {
      img.decode().then(finish, finish);
    };
    if (img.complete) decode();
    else {
      img.addEventListener('load', decode, { once: true });
      img.addEventListener('error', finish, { once: true });
    }
    return () => {
      img.removeEventListener('load', decode);
      img.removeEventListener('error', finish);
      finish();
    };
  }, [mode, src]);

  return <img ref={ref} src={src} alt="" draggable={false} decoding="sync" style={{ display: 'block', ...style }} />;
}
