import type { JSX } from 'react';
import type { Locale } from '../../engine/schema';
import { localeTextStyle } from '../../styles/text';
import { ReadyImage } from './ReadyImage';
import { COLORS, FRAME, GLASS_BUTTON, NAV_BAR, NAV_BAR_BLUR, TYPE } from './tokens';

// Stacked backdrop blurs, each masked to a band, approximate Figma's progressive blur
// (strongest at the top edge, none at the bottom edge).
function ProgressiveBlur(): JSX.Element {
  const n = NAV_BAR_BLUR.layers;
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const k = i + 1;
        const pct = (j: number) => `${(j / n) * 100}%`;
        const mask =
          k === n
            ? `linear-gradient(to top, transparent ${pct(k - 1)}, black ${pct(k)})`
            : `linear-gradient(to top, transparent ${pct(k - 1)}, black ${pct(k)}, transparent ${pct(k + 1)})`;
        const blur = `blur(${(NAV_BAR_BLUR.topBlurPx * k) / n}px)`;
        return (
          <div
            key={k}
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              backdropFilter: blur,
              WebkitBackdropFilter: blur,
              maskImage: mask,
              WebkitMaskImage: mask,
            }}
          />
        );
      })}
    </>
  );
}

function GlassButton(props: { iconSrc: string }): JSX.Element {
  const frost = `blur(${GLASS_BUTTON.frostBlurPx}px)`;
  return (
    <div
      style={{
        position: 'relative',
        width: NAV_BAR.buttonSize,
        height: NAV_BAR.buttonSize,
        boxSizing: 'border-box',
        padding: NAV_BAR.buttonPadding,
        borderRadius: 9999,
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: GLASS_BUTTON.shadow,
        backdropFilter: frost,
        WebkitBackdropFilter: frost,
      }}
    >
      <div aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: 9999, background: COLORS.glassFill }} />
      <ReadyImage
        src={props.iconSrc}
        style={{ position: 'relative', width: NAV_BAR.iconSize, height: NAV_BAR.iconSize, display: 'block' }}
      />
      <div
        aria-hidden
        style={{ position: 'absolute', inset: 0, borderRadius: 'inherit', boxShadow: GLASS_BUTTON.innerShadow }}
      />
    </div>
  );
}

export function NavBar(props: { title: string; locale: Locale; leadingIconSrc: string; trailingIconSrc: string }): JSX.Element {
  return (
    <div
      data-thread-nav=""
      style={{ position: 'absolute', left: 0, top: 0, width: FRAME.width, height: NAV_BAR.height }}
    >
      <ProgressiveBlur />
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: COLORS.navBar }} />
      <div
        style={{
          position: 'relative',
          height: '100%',
          boxSizing: 'border-box',
          padding: NAV_BAR.padding,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <GlassButton iconSrc={props.leadingIconSrc} />
        <p
          style={{
            flex: '1 0 0',
            minWidth: 1,
            margin: 0,
            ...TYPE.title,
            color: COLORS.textPrimary,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            ...localeTextStyle(props.locale),
          }}
        >
          {props.title}
        </p>
        <GlassButton iconSrc={props.trailingIconSrc} />
      </div>
    </div>
  );
}
