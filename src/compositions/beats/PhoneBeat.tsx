import type { CSSProperties } from 'react';
import type { Background, Frame, PhoneBeat } from '../../engine/schema';
import { useBeat, useFrameContext } from '../../engine/FrameContext';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { VideoFrame } from '../../engine/media/VideoFrame';
import { getAsset } from '../../engine/timeline';
import { ContactShadow } from '../device/ContactShadow';
import { DeviceFrame } from '../device/DeviceFrame';
import { deviceBounds, deviceLayout } from '../device/geometry';
import { phoneMotion, phonePunchIn } from '../device/motion';
import { phoneBeatPoseOpacity } from '../device3d/motion3d';
import { Phone3D } from '../device3d/Phone3D';
import { ScreenStack } from '../screens/ScreenStack';

const FILL: CSSProperties = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' };

export function PhoneBeatView({ beat }: { beat: PhoneBeat }) {
  const { project, format, layers } = useFrameContext();
  const { frame } = useBeat();
  const frameBox: CSSProperties = { position: 'absolute', left: 0, top: 0, width: format.width, height: format.height };

  if (beat.device.kind === 'webgl3d') {
    // Same pose opacity overlays get from PhoneOverlayRenderer; the wrapper stays mounted so the WebGL slot never remounts.
    const opacity = phoneBeatPoseOpacity(beat, frame, format);
    return (
      <div style={frameBox}>
        {layers.background && <PhoneBackground background={beat.background} frame={frame} />}
        {layers.phone && (
          <div data-phone-beat-fade="" style={{ ...frameBox, opacity: opacity < 1 ? opacity : undefined }}>
            <Phone3D beat={beat} device={beat.device} frame={frame} />
          </div>
        )}
      </div>
    );
  }

  const layout = deviceLayout(project, beat, format);
  const motion = phoneMotion(beat, frame, deviceBounds(layout), format);
  const punch = phonePunchIn(beat, frame, layout.body, format.id);
  const tx = motion.x + punch.offsetX;
  const ty = motion.y + punch.offsetY;
  const hasPunch = punch.scale !== 1;
  const moved = tx !== 0 || ty !== 0 || hasPunch;
  const transform = !moved
    ? undefined
    : hasPunch
      ? `translate(${tx}px, ${ty}px) scale(${punch.scale})`
      : `translate(${tx}px, ${ty}px)`;
  const originX = layout.body.x + layout.body.width / 2;
  const originY = layout.body.y + layout.body.height / 2;

  return (
    <div style={frameBox}>
      {layers.background && <PhoneBackground background={beat.background} frame={frame} />}
      {layers.phone && beat.contactShadow && (
        <ContactShadow body={layout.body} distance={Math.hypot(motion.x, motion.y)} />
      )}
      {layers.phone && (
        // Device and screen share this single transform, so they can't drift apart.
        <div
          style={{
            ...frameBox,
            transform,
            transformOrigin: hasPunch ? `${originX}px ${originY}px` : undefined,
          }}
        >
          <DeviceFrame beat={beat} layout={layout}>
            <ScreenStack beat={beat} frame={frame} width={layout.screen.width} height={layout.screen.height} />
          </DeviceFrame>
        </div>
      )}
    </div>
  );
}

function PhoneBackground({ background, frame }: { background: Background; frame: Frame }) {
  const { project } = useFrameContext();
  switch (background.kind) {
    case 'transparent':
      return null;
    case 'color':
      return <div style={{ ...FILL, background: background.color ?? '#ffffff' }} />;
    case 'image':
    case 'video': {
      const asset = getAsset(project, background.asset);
      const fit = background.fit ?? 'cover';
      return (
        <>
          <div style={{ ...FILL, background: background.color ?? asset?.edgeColor ?? 'transparent' }} />
          {asset && background.kind === 'image' && <ImageAsset asset={asset} fit={fit} style={FILL} />}
          {asset && background.kind === 'video' && <VideoFrame asset={asset} sourceFrame={frame} fit={fit} style={FILL} />}
        </>
      );
    }
    default: {
      const unhandled: never = background.kind;
      throw new Error(`Unknown background kind: ${String(unhandled)}`);
    }
  }
}
