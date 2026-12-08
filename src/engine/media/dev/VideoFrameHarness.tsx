// Dev harness for preview-mode VideoFrame: an editor-like clock driving one <video>.
// Open /dev/render-videoframe.html?src=/cache/test/clip.webm&fps=24 ; window.__videoHarness drives it.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { layerVisibility } from '../../contracts';
import { createEmptyProject } from '../../defaults';
import { getFormat } from '../../formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue } from '../../FrameContext';
import type { Asset } from '../../schema';
import { buildTimeline } from '../../timeline';
import { VideoFrame } from '../VideoFrame';

export interface VideoHarness {
  setFrame(frame: number): void;
  play(): void;
  pause(): void;
  frame(): number;
  video(): HTMLVideoElement | null;
}

declare global {
  interface Window { __videoHarness: VideoHarness }
}

const params = new URLSearchParams(window.location.search);
const fps = Number(params.get('fps') ?? 24);
const asset: Asset = {
  id: 'harness-video',
  kind: 'video',
  path: (params.get('src') ?? '').replace(/^\/+/, ''),
  fps,
  source: { type: 'file' },
};
const project = createEmptyProject('VideoFrame harness');
const base: Omit<FrameContextValue, 'frame' | 'playing'> = {
  project,
  timeline: buildTimeline(project),
  fps,
  format: getFormat('16x9'),
  locale: 'en-US',
  mode: 'preview',
  layers: layerVisibility('combined'),
  assetUrl: defaultAssetUrl,
  showPlaceholderLabels: true,
};

function Harness(): JSX.Element {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  // Like the editor transport: while playing, the clock advances from wall time on every animation frame.
  useEffect(() => {
    if (!playing) return;
    const startFrame = frameRef.current;
    const startedAt = performance.now();
    let raf = requestAnimationFrame(function tick() {
      setFrame(startFrame + Math.floor(((performance.now() - startedAt) / 1000) * fps));
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  window.__videoHarness = {
    setFrame,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    frame: () => frameRef.current,
    video: () => document.querySelector('video'),
  };

  return (
    <FrameContext.Provider value={{ ...base, frame, playing }}>
      <VideoFrame asset={asset} sourceFrame={frame} style={{ width: 320, height: 240 }} />
      <div style={{ font: '14px system-ui' }}>
        frame {frame} {playing ? '(playing)' : '(paused)'}
      </div>
    </FrameContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
