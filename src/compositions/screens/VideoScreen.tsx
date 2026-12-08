import type { Frame, ScreenState } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { VideoFrame } from '../../engine/media/VideoFrame';
import { getAsset } from '../../engine/timeline';
import { PlaceholderAssetTag, PlaceholderCard } from './PlaceholderScreen';
import { videoSourceFrame } from './screenState';

export function VideoScreen({
  state,
  clock,
  width,
  height,
}: {
  state: Extract<ScreenState, { kind: 'video' }>;
  clock: Frame;
  width: number;
  height: number;
}) {
  const { project, showPlaceholderLabels } = useFrameContext();
  const asset = getAsset(project, state.asset);
  if (!asset) return <PlaceholderCard title="Missing screen recording" body={state.asset} width={width} />;

  return (
    <>
      <VideoFrame
        asset={asset}
        sourceFrame={videoSourceFrame(state, clock)}
        fit="cover"
        style={{ position: 'absolute', left: 0, top: 0, width, height }}
      />
      {asset.placeholder && showPlaceholderLabels && (
        <PlaceholderAssetTag width={width} text={`PLACEHOLDER — ${asset.label ?? 'unapproved screen recording'}`} />
      )}
    </>
  );
}
