import type { CSSProperties, JSX } from 'react';
import { ReadyImage } from '../ReadyImage';
import {
  type AvatarCrop,
  COLORS,
  HEADER,
  HOME_INDICATOR,
  MUSE_CHAT_ASSETS,
  RING,
  SCREEN,
  TAB_BAR,
  TYPE,
} from './tokens';

type AssetUrl = (path: string) => string;

export function Icon(props: { src: string; size: number; style?: CSSProperties }): JSX.Element {
  return (
    <ReadyImage
      src={props.src}
      style={{ display: 'block', width: props.size, height: props.size, flexShrink: 0, ...props.style }}
    />
  );
}

// Circular avatar; images that are not portraits are cropped onto their focal point.
export function MuseAvatar(props: { src: string; size: number; crop?: AvatarCrop; style?: CSSProperties }): JSX.Element {
  const crop = props.crop;
  return (
    <div
      style={{
        position: 'relative',
        width: props.size,
        height: props.size,
        borderRadius: 9999,
        overflow: 'hidden',
        flexShrink: 0,
        ...props.style,
      }}
    >
      <ReadyImage
        src={props.src}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          ...(crop
            ? {
                transformOrigin: `${crop.x * 100}% ${crop.y * 100}%`,
                transform: `translate(${(0.5 - crop.x) * 100}%, ${(0.5 - crop.y) * 100}%) scale(${crop.zoom})`,
              }
            : null),
        }}
      />
    </div>
  );
}

export function StatusBar(props: { assetUrl: AssetUrl }): JSX.Element {
  return (
    <ReadyImage
      src={props.assetUrl(MUSE_CHAT_ASSETS.statusBar)}
      style={{ position: 'absolute', left: 0, top: 0, width: SCREEN.width, height: 62, display: 'block' }}
    />
  );
}

const headerButton: CSSProperties = {
  position: 'absolute',
  top: HEADER.top,
  height: HEADER.button,
  boxSizing: 'border-box',
  borderRadius: 9999,
  background: COLORS.surface,
  boxShadow: RING,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

// Figma "Tab Nav Bar": menu button, the Muse's avatar and name, and the call / gift capsule.
export function Header(props: { name: string; avatarSrc: string; avatarCrop?: AvatarCrop; assetUrl: AssetUrl }): JSX.Element {
  const { assetUrl } = props;
  const avatarLeft = (SCREEN.width - HEADER.avatar) / 2;
  return (
    <div data-musechat-header="" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <div style={{ ...headerButton, left: HEADER.paddingX, width: HEADER.button }}>
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.menu)} size={HEADER.iconSize} />
      </div>
      <div
        style={{
          ...headerButton,
          left: SCREEN.width - HEADER.paddingX - HEADER.trailingWidth,
          width: HEADER.trailingWidth,
          gap: HEADER.trailingGap,
        }}
      >
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.phone)} size={HEADER.iconSize} />
        <Icon src={assetUrl(MUSE_CHAT_ASSETS.gift)} size={HEADER.iconSize} />
      </div>
      <p
        style={{
          position: 'absolute',
          left: 0,
          top: HEADER.nameTop,
          width: SCREEN.width,
          margin: 0,
          ...TYPE.name,
          color: COLORS.textPrimary,
          textAlign: 'center',
          whiteSpace: 'nowrap',
          transform: `translateX(${HEADER.nameShiftX}px)`,
        }}
      >
        {props.name}
      </p>
      <MuseAvatar
        src={props.avatarSrc}
        size={HEADER.avatar}
        crop={props.avatarCrop}
        style={{
          position: 'absolute',
          left: Math.floor(avatarLeft),
          top: HEADER.top,
          transform: `translateX(${avatarLeft - Math.floor(avatarLeft)}px)`,
          boxShadow: HEADER.avatarShadow,
          overflow: 'hidden',
        }}
      />
    </div>
  );
}

// Figma "Tab Bar": the floating five-tab capsule with the chat tab selected. Unlike the composer's, this stroke
// takes layout space (the capsule is 64px tall), and the five 67.4px tabs overrun the content box by 2px.
export function TabBar(props: { assetUrl: AssetUrl }): JSX.Element {
  return (
    <div
      data-musechat-tabbar=""
      style={{
        position: 'absolute',
        left: TAB_BAR.marginX,
        top: TAB_BAR.top,
        width: SCREEN.width - TAB_BAR.marginX * 2,
        boxSizing: 'border-box',
        padding: TAB_BAR.padding,
        border: `1px solid ${COLORS.divider}`,
        borderRadius: 9999,
        background: COLORS.surface,
        display: 'flex',
        justifyContent: 'space-between',
      }}
    >
      {MUSE_CHAT_ASSETS.tabs.map((src, i) => (
        <div
          key={src}
          style={{
            width: TAB_BAR.tabWidth,
            height: TAB_BAR.tabHeight,
            flexShrink: 0,
            borderRadius: 9999,
            background: i === 0 ? COLORS.tabSelected : undefined,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon src={props.assetUrl(src)} size={TAB_BAR.iconSize} />
        </div>
      ))}
    </div>
  );
}

export function HomeIndicator(): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: HOME_INDICATOR.x,
        top: HOME_INDICATOR.y,
        width: HOME_INDICATOR.width,
        height: HOME_INDICATOR.height,
        borderRadius: HOME_INDICATOR.radius,
        background: COLORS.homeIndicator,
        transform: `translateX(${HOME_INDICATOR.shiftX}px)`,
      }}
    />
  );
}
