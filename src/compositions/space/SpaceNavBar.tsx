import type { JSX } from 'react';
import { ReadyImage } from '../thread/ReadyImage';
import { AVATAR, AVATAR_IMAGE, COLORS, GLASS, ICONS, NAV, SCRIM, SPACE_SCREEN } from './tokens';

const DARK_SCRIM =
  'linear-gradient(to bottom, rgba(8, 12, 22, 0.5) 0%, rgba(8, 12, 22, 0.2) 54%, rgba(8, 12, 22, 0) 100%)';

function GlassButton(props: { x: number; iconSrc: string; label: string; dark: boolean }): JSX.Element {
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
          background: props.dark ? 'rgba(0, 0, 0, 0.26)' : COLORS.glassShadow,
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
          background: props.dark ? 'rgba(15, 20, 32, 0.36)' : COLORS.glassFill,
          backdropFilter: props.dark ? 'blur(14px)' : undefined,
          WebkitBackdropFilter: props.dark ? 'blur(14px)' : undefined,
          boxShadow: props.dark
            ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 4px 16px rgba(0, 0, 0, 0.22)'
            : GLASS.rim,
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
            filter: props.dark ? 'invert(1)' : undefined,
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
  /** 'dark' renders subtle dark vignette + frosted dark-glass buttons with white icons over full-bleed hero banners. */
  tone?: 'light' | 'dark';
}): JSX.Element {
  const dark = props.tone === 'dark';
  return (
    <div
      data-space-nav=""
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: dark ? 10 : undefined,
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: SPACE_SCREEN.width,
          height: dark ? 124 : SCRIM.height,
          background: dark ? DARK_SCRIM : SCRIM.gradient,
        }}
      />
      <GlassButton x={NAV.leadingX} iconSrc={props.assetUrl(ICONS.menu)} label={props.labels.menu} dark={dark} />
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
          boxShadow: dark
            ? '0 4px 14px rgba(0, 0, 0, 0.28), 0 0 0 1.5px rgba(255, 255, 255, 0.38)'
            : AVATAR.shadow,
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
      <GlassButton x={NAV.trailingX} iconSrc={props.assetUrl(ICONS.more)} label={props.labels.more} dark={dark} />
    </div>
  );
}
