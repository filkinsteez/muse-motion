import type { ReactNode } from 'react';
import type { PhoneBeat, Rect } from '../../engine/schema';
import { useFrameContext } from '../../engine/FrameContext';
import { FONT_STACK } from '../../styles/text';
import { AssetDevice } from './AssetDevice';
import type { DeviceLayout } from './geometry';
import { PlaceholderDevice } from './PlaceholderDevice';

export function deviceLabel(beat: PhoneBeat, layout: DeviceLayout): string | undefined {
  if (layout.kind === 'asset') {
    if (!layout.asset.placeholder) return undefined;
    return layout.asset.label ? `PLACEHOLDER DEVICE — ${layout.asset.label}` : 'PLACEHOLDER DEVICE';
  }
  return beat.device.kind === 'asset' ? 'PLACEHOLDER DEVICE — device asset missing' : 'PLACEHOLDER DEVICE';
}

/** Device chrome in frame coordinates (at rest) with the screen content clipped to its aperture. */
export function DeviceFrame({ beat, layout, children }: { beat: PhoneBeat; layout: DeviceLayout; children: ReactNode }) {
  const { showPlaceholderLabels } = useFrameContext();
  const label = showPlaceholderLabels ? deviceLabel(beat, layout) : undefined;

  return (
    <>
      {layout.kind === 'asset' ? (
        <AssetDevice layout={layout}>{children}</AssetDevice>
      ) : (
        <PlaceholderDevice layout={layout}>{children}</PlaceholderDevice>
      )}
      {label && <DeviceTag body={layout.body} text={label} />}
    </>
  );
}

function DeviceTag({ body, text }: { body: Rect; text: string }) {
  const size = Math.max(13, Math.round(body.height * 0.0135));
  return (
    <div
      style={{
        position: 'absolute',
        left: Math.round(body.x),
        top: Math.round(body.y + body.height + body.height * 0.022),
        width: Math.round(body.width),
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <span
        style={{
          fontFamily: FONT_STACK,
          fontSize: size,
          lineHeight: 1,
          fontWeight: 600,
          letterSpacing: '0.08em',
          color: '#5d6168',
          background: 'rgba(243, 244, 245, 0.94)',
          border: '1px solid rgba(17, 17, 18, 0.1)',
          borderRadius: 999,
          padding: `${Math.round(size * 0.45)}px ${Math.round(size * 0.8)}px`,
          whiteSpace: 'nowrap',
        }}
      >
        {text}
      </span>
    </div>
  );
}
