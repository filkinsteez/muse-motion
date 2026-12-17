import type { CSSProperties, JSX } from 'react';
import { EASINGS } from '../../engine/easing';
import { ReadyImage } from '../thread/ReadyImage';
import type { AssetUrl } from './familyHub/parts';
import { CHECKS, type CheckIcon } from './motion';
import { COLORS as SPACE_COLORS, ICONS, TYPE_PLACEHOLDER } from './tokens';

export const FIGMA_SCREEN = {
  width: 393,
  height: 852,
  radius: 52,
  navHeight: 114,
  contentHeight: 738,
  background: '#fcfcfc',
} as const;

export const FIGMA_MOCK_ASSETS = {
  jollyNavAvatar: 'assets/figma/space/mocks/parts/jolly-nav-avatar.png',
  pineHollowCabin: 'assets/figma/space/mocks/parts/pine-hollow-cabin.png',
  inviteAvatars: 'assets/figma/space/mocks/parts/invite-avatars.png',
  saturdayShoppingIllustration: 'assets/figma/space/mocks/parts/saturday-shopping-illustration.png',
} as const;

export const BLUE_SENT_CHECK: CheckIcon = {
  ...CHECKS.assigned,
  fill: '#0064d4',
};

export const easeOutCubic = EASINGS.easeOutCubic;
export const easeOutQuint = EASINGS.easeOutQuint;
export const easeInOutCubic = EASINGS.easeInOutCubic;

/**
 * Pure 2D monotonic motion-design rise (opacity + translateY + optional scale).
 * Never uses 3D transforms (translate3d/translateZ) so Phone3D never promotes mid-frame compositor layers.
 */
export function riseStyle(t: number, shiftPx = 14, scaleFrom = 1): CSSProperties {
  if (t <= 0) {
    const tf = scaleFrom < 1 ? `translateY(${shiftPx}px) scale(${scaleFrom})` : `translateY(${shiftPx}px)`;
    return { opacity: 0, transform: tf };
  }
  if (t >= 1) return { opacity: 1 };
  const y = shiftPx * (1 - t);
  if (scaleFrom < 1) {
    const s = scaleFrom + (1 - scaleFrom) * t;
    return { opacity: t, transform: `translateY(${y.toFixed(2)}px) scale(${s.toFixed(4)})` };
  }
  return { opacity: t, transform: `translateY(${y.toFixed(2)}px)` };
}

function FigmaNavButton(props: { left: number; iconSrc: string; label: string }): JSX.Element {
  return (
    <div
      role="img"
      aria-label={props.label}
      style={{
        position: 'absolute',
        left: props.left,
        top: 60,
        width: 44,
        height: 44,
        borderRadius: 9999,
        background: '#ffffff',
        border: '1px solid #e5e5e5',
        boxSizing: 'border-box',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.03)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ReadyImage src={props.iconSrc} style={{ width: 20, height: 20, display: 'block' }} />
    </div>
  );
}

/**
 * Pixel-faithful top navigation bar shared by Figma 161:1410, 161:1601, and 161:3916:
 * crisp circular white menu/more buttons with subtle 1px border + centered @3x plush Jolly avatar.
 */
export function FigmaSpaceNavBar(props: {
  assetUrl: AssetUrl;
  reveal: number;
  labels?: { menu?: string; more?: string; avatar?: string };
}): JSX.Element {
  const t = props.reveal;
  return (
    <div
      data-space-nav=""
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: FIGMA_SCREEN.width,
        height: FIGMA_SCREEN.navHeight,
        pointerEvents: 'none',
        ...riseStyle(t, 8, 1),
      }}
    >
      <FigmaNavButton
        left={20}
        iconSrc={props.assetUrl(ICONS.menu)}
        label={props.labels?.menu ?? 'Navigation and menu access'}
      />
      <div
        role="img"
        aria-label={props.labels?.avatar ?? 'Muse'}
        data-space-nav-avatar=""
        style={{
          position: 'absolute',
          left: 168.5,
          top: 57,
          width: 56,
          height: 56,
        }}
      >
        <ReadyImage
          src={props.assetUrl(FIGMA_MOCK_ASSETS.jollyNavAvatar)}
          style={{ width: 56, height: 56, display: 'block' }}
        />
      </div>
      <FigmaNavButton
        left={329}
        iconSrc={props.assetUrl(ICONS.more)}
        label={props.labels?.more ?? 'More options and menu access'}
      />
    </div>
  );
}

export function FigmaHomeIndicator(): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: 129,
        top: 836,
        width: 134,
        height: 5,
        borderRadius: 3,
        background: '#111112',
        transform: 'translateX(0.5px)',
      }}
    />
  );
}

export function FigmaPlaceholderPill(props: { show: boolean; reason?: string }): JSX.Element | null {
  if (!props.show || !props.reason) return null;
  return (
    <div
      data-space-placeholder=""
      lang="en"
      style={{
        position: 'absolute',
        left: 24,
        right: 24,
        bottom: 34,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          padding: '4px 10px',
          borderRadius: 9999,
          background: SPACE_COLORS.placeholderFill,
          color: SPACE_COLORS.placeholderText,
          ...TYPE_PLACEHOLDER,
          letterSpacing: 0.2,
          textAlign: 'center',
        }}
      >
        {`PLACEHOLDER — ${props.reason}`}
      </div>
    </div>
  );
}
