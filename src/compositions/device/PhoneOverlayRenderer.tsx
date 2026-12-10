import type { CSSProperties } from 'react';
import { clamp } from '../../engine/easing';
import { useFrameContext } from '../../engine/FrameContext';
import type { Frame, PhoneBeat } from '../../engine/schema';
import { Phone3D } from '../device3d/Phone3D';
import { ScreenStack } from '../screens/ScreenStack';
import { ContactShadow } from './ContactShadow';
import { DeviceFrame } from './DeviceFrame';
import { deviceBounds, deviceLayout } from './geometry';
import { phoneMotion, phonePunchIn } from './motion';

/**
 * Shared transparent-background phone renderer for independent DeviceOverlay clips (in Sequence.tsx)
 * and legacy embedded CardBeat.phone overlays (in CardBeat.tsx).
 */
export function PhoneOverlayRenderer({
  phoneBeat,
  frame,
  zIndex = 20,
  opacity = 1,
  depthShadowStrength = 0,
  dataAttr,
}: {
  phoneBeat: PhoneBeat;
  frame: Frame;
  zIndex?: number;
  opacity?: number;
  depthShadowStrength?: number;
  dataAttr?: Record<string, string>;
}): JSX.Element {
  const { project, format } = useFrameContext();
  const frameBox: CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: format.width,
    height: format.height,
    pointerEvents: 'none',
  };
  const clampedOpacity = clamp(opacity, 0, 1);
  const overlayBox: CSSProperties = {
    ...frameBox,
    zIndex,
    opacity: clampedOpacity < 1 ? clampedOpacity : undefined,
    isolation: 'isolate',
  };

  switch (phoneBeat.device.kind) {
    case 'webgl3d':
      return (
        <div {...dataAttr} style={overlayBox}>
          <Phone3D beat={phoneBeat} device={phoneBeat.device} frame={frame} depthShadowStrength={depthShadowStrength} />
        </div>
      );
    case 'placeholder':
    case 'asset': {
      const layout = deviceLayout(project, phoneBeat, format);
      const motion = phoneMotion(phoneBeat, frame, deviceBounds(layout), format);
      const punch = phonePunchIn(phoneBeat, frame, layout.body, format.id);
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
      const shadowAlpha = clamp(depthShadowStrength, 0, 1) * clamp(motion.arrival * (1 - motion.departure), 0, 1);
      return (
        <div {...dataAttr} style={overlayBox}>
          {phoneBeat.contactShadow && <ContactShadow body={layout.body} distance={Math.hypot(motion.x, motion.y)} />}
          {shadowAlpha > 0.002 && (
            <div
              data-depth-shadow="true"
              aria-hidden
              style={{
                position: 'absolute',
                left: layout.body.x + tx + 8,
                top: layout.body.y + ty + 8,
                width: Math.max(20, layout.body.width - 16),
                height: Math.max(40, layout.body.height - 16),
                borderRadius: Math.round(layout.body.width * 0.14),
                opacity: shadowAlpha,
                boxShadow: '0 24px 56px rgba(10, 14, 24, 0.22), 0 8px 20px rgba(10, 14, 24, 0.11)',
              }}
            />
          )}
          <div
            style={{
              ...frameBox,
              transform,
              transformOrigin: hasPunch ? `${originX}px ${originY}px` : undefined,
            }}
          >
            <DeviceFrame beat={phoneBeat} layout={layout}>
              <ScreenStack beat={phoneBeat} frame={frame} width={layout.screen.width} height={layout.screen.height} />
            </DeviceFrame>
          </div>
        </div>
      );
    }
    default: {
      const unhandled: never = phoneBeat.device;
      throw new Error(`Unknown phone overlay device kind: ${JSON.stringify(unhandled)}`);
    }
  }
}
