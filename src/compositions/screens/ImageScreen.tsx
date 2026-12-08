import type { CSSProperties } from 'react';
import type { ScreenState } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { getAsset } from '../../engine/timeline';
import { PlaceholderAssetTag, PlaceholderCard } from './PlaceholderScreen';

export function ImageScreen({
  state,
  width,
  height,
}: {
  state: Extract<ScreenState, { kind: 'image' }>;
  width: number;
  height: number;
}) {
  const { project, showPlaceholderLabels } = useFrameContext();
  const asset = getAsset(project, state.asset);
  if (!asset) return <PlaceholderCard title="Missing screen image" body={state.asset} width={width} />;

  const fit = state.fit ?? 'top';
  let style: CSSProperties = { position: 'absolute', left: 0, top: 0, width, height };
  let assetFit: 'cover' | 'contain' | 'top' = fit;
  if (fit === 'top' && asset.width && asset.height) {
    // Fit the width and anchor the top; a taller capture runs off the bottom of the aperture.
    style = { ...style, height: (width * asset.height) / asset.width };
    assetFit = 'cover';
  }

  return (
    <>
      <ImageAsset asset={asset} fit={assetFit} style={style} />
      {asset.placeholder && showPlaceholderLabels && (
        <PlaceholderAssetTag width={width} text={`PLACEHOLDER — ${asset.label ?? 'unapproved screen image'}`} />
      )}
    </>
  );
}
