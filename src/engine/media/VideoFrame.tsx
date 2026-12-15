import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { clamp } from '../easing';
import { useFrameContext } from '../FrameContext';
import type { Asset, Frame } from '../schema';
import { reportMediaError } from './mediaErrors';
import { useImageReady } from './useImageReady';
import { syncVideo, type SyncTarget } from './videoSync';

interface VideoFrameProps { asset: Asset; sourceFrame: Frame; style?: CSSProperties; fit?: 'cover' | 'contain' }

const PLACEHOLDER_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  padding: 24,
  background: '#d9d9de',
  color: '#5b5f66',
  fontSize: 28,
  textAlign: 'center',
};

/**
 * sourceFrame is in PROJECT fps. Render mode shows pre-extracted frames in an <img> (never a <video>);
 * preview mode plays a muted <video> kept in sync with the editor clock.
 */
export function VideoFrame(props: VideoFrameProps): JSX.Element {
  const { mode } = useFrameContext();
  return mode === 'render' ? <RenderedVideoFrame {...props} /> : <PreviewVideo {...props} />;
}

function RenderedVideoFrame({ asset, sourceFrame, style, fit = 'cover' }: VideoFrameProps): JSX.Element {
  const ctx = useFrameContext();
  const ref = useRef<HTMLImageElement>(null);
  const source = ctx.frameSources?.[asset.id];
  // Motion-blur sub-frames (fractional sourceFrame, always within ±0.5 of a frame) snap to the nearest extracted
  // frame: footage already has its own shutter, so mixing in a neighbouring frame would double-expose it.
  const index = source ? clamp(Math.round(sourceFrame), 0, Math.max(0, source.frameCount - 1)) : 0;
  const src = source ? source.urlPattern.replace('{frame}', String(index).padStart(6, '0')) : undefined;
  useImageReady(ref, src, `video ${asset.id} frame ${index}`, true, 'frame-source');

  useLayoutEffect(() => {
    if (!source) reportMediaError({ kind: 'frame-source', label: `no extracted frames for video ${asset.id}`, src: asset.path });
  }, [source, asset.id, asset.path]);

  if (!src) {
    return (
      <div style={{ ...PLACEHOLDER_STYLE, ...style }}>
        {ctx.showPlaceholderLabels ? `PLACEHOLDER — no extracted frames for ${asset.id}` : null}
      </div>
    );
  }
  return <img ref={ref} src={src} alt="" draggable={false} style={{ display: 'block', objectFit: fit, ...style }} />;
}

function PreviewVideo({ asset, sourceFrame, style, fit = 'cover' }: VideoFrameProps): JSX.Element {
  const ctx = useFrameContext();
  const ref = useRef<HTMLVideoElement>(null);
  const sources = [...new Set([asset.proxyPath, asset.path].filter((p): p is string => Boolean(p)))];
  const [sourceIndex, setSourceIndex] = useState(0);
  const target: SyncTarget = { time: (Math.max(0, sourceFrame) + 0.5) / ctx.fps, playing: ctx.playing, fps: ctx.fps };
  const latest = useRef(target);
  latest.current = target;

  useEffect(() => {
    setSourceIndex(0);
  }, [asset.id, asset.proxyPath, asset.path]);

  useEffect(() => {
    const video = ref.current;
    if (video) syncVideo(video, latest.current);
  }, [target.time, target.playing, target.fps, sourceIndex]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const resync = () => syncVideo(video, latest.current);
    video.addEventListener('loadedmetadata', resync);
    video.addEventListener('seeked', resync);
    video.addEventListener('canplay', resync);
    return () => {
      video.removeEventListener('loadedmetadata', resync);
      video.removeEventListener('seeked', resync);
      video.removeEventListener('canplay', resync);
    };
  }, [sourceIndex]);

  const src = sources[sourceIndex];
  if (!src) {
    return (
      <div style={{ ...PLACEHOLDER_STYLE, ...style }}>
        {`PLACEHOLDER — this browser can't play ${asset.label ?? asset.id}; add an H.264 preview proxy`}
      </div>
    );
  }
  return (
    <video
      key={src}
      ref={ref}
      src={ctx.assetUrl(src)}
      crossOrigin="anonymous"
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      onError={() => setSourceIndex((i) => i + 1)}
      style={{ display: 'block', objectFit: fit, ...style }}
    />
  );
}
