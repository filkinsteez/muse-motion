import type { CSSProperties, ReactNode } from 'react';
import type { AssetDeviceLayout } from './geometry';
import type { Rect } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { DeviceImage } from './DeviceImage';

function box(rect: Rect): CSSProperties {
  return { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height };
}

/**
 * Photographed device: optional shadow image, then the screen clipped to the aperture, then the frame
 * image (transparent display) and the optional glass overlay on top.
 */
export function AssetDevice({ layout, children }: { layout: AssetDeviceLayout; children: ReactNode }) {
  const { assetUrl } = useFrameContext();
  const { asset, body, screen } = layout;
  const { shadowPath, glassPath } = asset.device;

  return (
    <>
      {shadowPath && <DeviceImage src={assetUrl(shadowPath)} style={box(body)} />}
      <div style={{ ...box(screen), borderRadius: screen.radius, overflow: 'hidden', background: '#000' }}>{children}</div>
      <DeviceImage src={assetUrl(asset.path)} style={box(body)} />
      {glassPath && <DeviceImage src={assetUrl(glassPath)} style={box(body)} />}
    </>
  );
}
