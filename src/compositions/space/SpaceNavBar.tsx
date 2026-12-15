import type { JSX } from 'react';
import { ReadyImage } from '../thread/ReadyImage';
import { AVATAR, AVATAR_IMAGE, COLORS, GLASS, ICONS, NAV, SCRIM, SPACE_SCREEN } from './tokens';

function GlassButton(props: { x: number; iconSrc: string; label: string }): JSX.Element {
  return (
    <>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: props.x,
          top: NAV.top + GLASS.shadowOffsetY,
          width: NAV.buttonSize,
          height: NAV.buttonSize,
          borderRadius: '50%',
          background: COLORS.glassShadow,
          filter: `blur(${GLASS.shadowBlurPx}px)`,
        }}
      />
      <div
        role="img"
        aria-label={props.label}
        style={{
          position: 'absolute',
          left: props.x,
          top: NAV.top,
          width: NAV.buttonSize,
          height: NAV.buttonSize,
          borderRadius: 9999,
          background: COLORS.glassFill,
          boxShadow: GLASS.rim,
        }}
      >
        <ReadyImage
          src={props.iconSrc}
          style={{
            position: 'absolute',
            left: NAV.iconInset,
            top: NAV.iconInset,
            width: NAV.iconSize,
            height: NAV.iconSize,
            display: 'block',
          }}
        />
      </div>
    </>
  );
}

export function SpaceNavBar(props: {
  assetUrl: (path: string) => string;
  labels: { menu: string; more: string; avatar: string };
  /** Optional override URL for the centered top Muse avatar (renders full-bleed cover instead of the Figma Jollybot crop). */
  avatarSrc?: string;
}): JSX.Element {
  return (
    <div data-space-nav="" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <div
        aria-hidden
        style={{ position: 'absolute', left: 0, top: 0, width: SPACE_SCREEN.width, height: SCRIM.height, background: SCRIM.gradient }}
      />
      <GlassButton x={NAV.leadingX} iconSrc={props.assetUrl(ICONS.menu)} label={props.labels.menu} />
      <div
        role="img"
        aria-label={props.labels.avatar}
        data-space-nav-avatar=""
        style={{
          position: 'absolute',
          left: NAV.avatarX,
          top: NAV.top,
          width: AVATAR.size,
          height: AVATAR.size,
          borderRadius: 9999,
          overflow: 'hidden',
          boxShadow: AVATAR.shadow,
        }}
      >
        {props.avatarSrc ? (
          <ReadyImage
            src={props.avatarSrc}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        ) : (
          <ReadyImage
            src={props.assetUrl(AVATAR_IMAGE)}
            style={{
              position: 'absolute',
              left: AVATAR.imageX,
              top: AVATAR.imageY,
              width: AVATAR.imageBox,
              height: AVATAR.imageBox,
              maxWidth: 'none',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        )}
      </div>
      <GlassButton x={NAV.trailingX} iconSrc={props.assetUrl(ICONS.more)} label={props.labels.more} />
    </div>
  );
}
