import { useRef, type CSSProperties } from 'react';
import { useFrameContext } from '../FrameContext';
import type { Asset } from '../schema';
import { useImageReady } from './useImageReady';

export function ImageAsset(props: { asset: Asset; style?: CSSProperties; fit?: 'cover' | 'contain' | 'top' }): JSX.Element {
  const { asset, style, fit = 'cover' } = props;
  const ctx = useFrameContext();
  const ref = useRef<HTMLImageElement>(null);
  const src = ctx.assetUrl(asset.path);
  const rendering = ctx.mode === 'render';
  useImageReady(ref, src, `image ${asset.id}`, rendering);
  return (
    <img
      ref={ref}
      src={src}
      crossOrigin="anonymous"
      // An empty alt keeps Chromium from drawing a broken-image icon into exports; the manifest flags missing files.
      alt={rendering ? '' : asset.label ?? ''}
      draggable={false}
      style={{
        display: 'block',
        objectFit: fit === 'top' ? 'cover' : fit,
        objectPosition: fit === 'top' ? 'center top' : 'center',
        ...style,
      }}
    />
  );
}
