import { getPlateFit } from '../../engine/defaults';
import { useBeat, useFrameContext } from '../../engine/FrameContext';
import { plateRect } from '../../engine/geometry';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { VideoFrame } from '../../engine/media/VideoFrame';
import type { Asset, Frame, SceneBeat } from '../../engine/schema';
import { getAsset, resolveScenePlate } from '../../engine/timeline';
import { FONT_STACK } from '../../styles/text';
import { SceneBubbles } from '../bubbles/SceneBubbles';

export function SceneBeatView({ beat }: { beat: SceneBeat }) {
  const { layers } = useFrameContext();
  const { frame } = useBeat();
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {layers.background ? <ScenePlate beat={beat} frame={frame} /> : null}
      {layers.bubbles ? <SceneBubbles beat={beat} frame={frame} /> : null}
    </div>
  );
}

/** Plate frames available at the project fps, when known. */
function plateFrameCount(asset: Asset, fps: number, extracted?: number): number | undefined {
  if (extracted) return extracted;
  if (asset.frameCount && (!asset.fps || Math.abs(asset.fps - fps) < 0.01)) return asset.frameCount;
  if (asset.durationSec) return Math.max(1, Math.floor(asset.durationSec * fps + 1e-6));
  return asset.frameCount;
}

function ScenePlate({ beat, frame }: { beat: SceneBeat; frame: Frame }) {
  const { project, format, fps, locale, frameSources, showPlaceholderLabels } = useFrameContext();
  const { assetId, trimInFrame } = resolveScenePlate(beat, locale);
  const asset = getAsset(project, assetId);
  const fit = getPlateFit(beat, format);
  const fill = fit.fill ?? asset?.edgeColor ?? '#ffffff';
  const drawable = asset && (asset.kind === 'video' || asset.kind === 'image') ? asset : undefined;

  let placeholder: string | null = null;
  if (!assetId) placeholder = 'no scene plate selected';
  else if (!asset) placeholder = `plate asset "${assetId}" is missing`;
  else if (!drawable) placeholder = `plate asset "${asset.id}" is not a video or image`;
  else if (asset.placeholder) placeholder = asset.label ?? 'plate is not approved';

  let content = null;
  if (drawable) {
    const rect = plateRect({ width: drawable.width ?? format.width, height: drawable.height ?? format.height }, fit, format);
    const fill100 = { width: '100%', height: '100%' };
    let media;
    if (drawable.kind === 'video') {
      const count = plateFrameCount(drawable, fps, frameSources?.[drawable.id]?.frameCount);
      const wanted = Math.max(0, frame + trimInFrame);
      media = <VideoFrame asset={drawable} sourceFrame={count ? Math.min(wanted, count - 1) : wanted} fit="cover" style={fill100} />;
    } else {
      media = <ImageAsset asset={drawable} fit="cover" style={fill100} />;
    }
    content = (
      <div style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>{media}</div>
    );
  }

  return (
    <div style={{ position: 'absolute', inset: 0, background: fill }}>
      {content}
      {placeholder && showPlaceholderLabels ? (
        <div
          style={{
            position: 'absolute',
            left: format.safe.left,
            top: format.safe.top,
            maxWidth: format.width - format.safe.left - format.safe.right,
            padding: '10px 18px',
            borderRadius: 12,
            background: 'rgba(17, 17, 18, 0.78)',
            color: '#ffffff',
            fontFamily: FONT_STACK,
            fontSize: 24,
            lineHeight: '30px',
            fontWeight: 600,
            boxSizing: 'border-box',
          }}
        >
          {`PLACEHOLDER — ${placeholder}`}
        </div>
      ) : null}
    </div>
  );
}
