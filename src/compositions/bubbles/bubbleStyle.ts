import type { CSSProperties } from 'react';
import type { Anchor, Locale } from '../../engine/schema';
import { FONT_STACK, localeTextStyle } from '../../styles/text';
import type { BubbleMetrics } from './metrics';

/** Host-page CSS scope boundary matching `COMPOSITION_CLASS` in `Composition.tsx` (avoids circular import). */
export const MEASURE_ROOT_CLASS = 'muse-composition';

/**
 * Inherited typography reset matching `Composition.tsx`'s `RENDER_PAGE_INHERITED` so a hidden
 * measurement layer portaled onto `document.body` computes bit-for-bit identical font metrics to
 * `render.html` while remaining 100% immune to ancestor transforms (`TransitionWrap` / editor `Stage`).
 */
export const MEASURE_ROOT_STYLE: CSSProperties = {
  color: '#000',
  colorScheme: 'light',
  direction: 'ltr',
  writingMode: 'horizontal-tb',
  fontFamily: FONT_STACK,
  fontSize: 16,
  lineHeight: 'normal',
  fontWeight: 400,
  fontStyle: 'normal',
  fontStretch: 'normal',
  fontVariant: 'normal',
  fontFeatureSettings: 'normal',
  fontVariationSettings: 'normal',
  WebkitFontSmoothing: 'auto',
  MozOsxFontSmoothing: 'auto',
  textRendering: 'auto',
  textSizeAdjust: 'auto',
  letterSpacing: 'normal',
  wordSpacing: 'normal',
  textAlign: 'start',
  textIndent: 0,
  textTransform: 'none',
  textShadow: 'none',
  textUnderlineOffset: 'auto',
  WebkitTextFillColor: 'currentcolor',
  whiteSpace: 'normal',
  textWrap: 'wrap',
  wordBreak: 'normal',
  overflowWrap: 'normal',
  hyphens: 'manual',
  tabSize: 8,
  position: 'fixed',
  left: -100000,
  top: 0,
  width: 0,
  height: 0,
  overflow: 'visible',
  visibility: 'hidden',
  pointerEvents: 'none',
};

/** Typography reset so host-page CSS (editor, render page) can't change bubble metrics. */
const TEXT_RESET: CSSProperties = {
  margin: 0,
  boxSizing: 'border-box',
  fontFamily: FONT_STACK,
  fontStyle: 'normal',
  fontKerning: 'normal',
  textTransform: 'none',
  textIndent: 0,
  textShadow: 'none',
  whiteSpace: 'normal',
  wordSpacing: 'normal',
  direction: 'ltr',
};

export function alignItems(align: Anchor['align']): CSSProperties['alignItems'] {
  return align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start';
}

/** Column holding the speaker label above the pill, both aligned to the bubble's side. */
export function blockStyle(align: Anchor['align']): CSSProperties {
  return { display: 'flex', flexDirection: 'column', alignItems: alignItems(align) };
}

export function labelStyle(m: BubbleMetrics, align: Anchor['align'], color: string, hasAvatar = false): CSSProperties {
  const pillPadX = Math.round(m.labelFontSize * 0.42);
  const avatarPad = Math.max(2, Math.round(m.labelFontSize * 0.14));
  const insetMargin = Math.max(0, Math.round(m.labelInset - pillPadX));
  const height = hasAvatar ? m.labelAvatarSize + avatarPad * 2 : m.labelLineHeight;
  return {
    ...TEXT_RESET,
    display: 'inline-flex',
    alignItems: 'center',
    ...(hasAvatar ? { gap: m.labelAvatarGap } : null),
    fontSize: m.labelFontSize,
    lineHeight: `${m.labelLineHeight}px`,
    height,
    fontWeight: 600,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    color,
    background: 'rgba(255, 255, 255, 0.9)',
    backdropFilter: 'blur(6px)',
    WebkitBackdropFilter: 'blur(6px)',
    borderRadius: 9999,
    boxShadow: '0 0 4px 1px rgba(255, 255, 255, 0.85)',
    textShadow: '0 0 4px rgba(255, 255, 255, 0.95), 0 0 1px rgba(255, 255, 255, 0.95)',
    paddingLeft: hasAvatar ? avatarPad : pillPadX,
    paddingRight: pillPadX,
    marginLeft: align === 'left' ? insetMargin : 0,
    marginRight: align === 'right' ? insetMargin : 0,
    marginBottom: m.labelGap,
  };
}

/** Circular owner portrait container nestled inside the legacy inline speaker label pill. */
export function labelAvatarStyle(m: BubbleMetrics): CSSProperties {
  return {
    position: 'relative',
    display: 'block',
    width: m.labelAvatarSize,
    height: m.labelAvatarSize,
    borderRadius: 9999,
    overflow: 'hidden',
    flexShrink: 0,
    background: '#f2f3f5',
    boxShadow: '0 0 0 1.5px rgba(255, 255, 255, 0.95), 0 1px 4px rgba(0, 0, 0, 0.12)',
  };
}

/**
 * Exact box coordinates (relative to the `[data-bubble-line]` bounding box) for a left-aligned
 * notched top-left corner human owner portrait (`#FFFFFF` cutout ring) carving into the top-left
 * corner of the speech bubble pill, with the speaker label sitting inline beside it.
 */
export interface NotchedBadgeGeometry {
  ownerOuter: number;
  ownerLeft: number;
  ownerTop: number;
  /** Right edge of the owner badge's outer white cutout ring. */
  badgeRight: number;
  /** Vertical offset from the block top to the speech bubble pill's top edge. */
  pillTop: number;
  /** How deep the owner's outer white cutout ring dips into the speech pill from `pillTop`. */
  ownerCutoutDepth: number;
  /** Top padding inside the notched pill so the first line of copy never touches the white cutout. */
  pillPadTop: number;
  /** Bottom padding inside the notched pill for balanced optical weight. */
  pillPadBottom: number;
  /** Left-aligned inline speaker label origin inside the block. */
  labelLeft: number;
  labelTop: number;
  /** Minimum pill width so even a one-word cue stays wider than the owner badge notching its corner. */
  minPillWidth: number;
}

export function notchedBadgeGeometry(m: BubbleMetrics): NotchedBadgeGeometry {
  const ownerOuter = m.notchOwnerSize + m.notchRing * 2;
  const ownerLeft = 0;
  const ownerTop = 0;
  const badgeRight = ownerOuter;
  const pillTop = m.notchRing + m.notchOwnerSize - m.notchDip;
  const ownerCutoutDepth = m.notchDip + m.notchRing;
  const pillPadTop = Math.max(Math.round(m.padY), ownerCutoutDepth + Math.round(m.fontSize * 0.16));
  const pillPadBottom = Math.round(m.padY * 1.08);
  const labelLeft = badgeRight + m.notchLabelGapX;
  const labelTop = Math.max(0, pillTop - m.labelLineHeight - m.notchLabelGapY);
  const minPillWidth = badgeRight + Math.round(m.padX * 0.75);
  return {
    ownerOuter,
    ownerLeft,
    ownerTop,
    badgeRight,
    pillTop,
    ownerCutoutDepth,
    pillPadTop,
    pillPadBottom,
    labelLeft,
    labelTop,
    minPillWidth,
  };
}

/** Left-aligned speaker attribution label perched cleanly along the pill's top edge beside the owner badge. */
export function notchedLabelStyle(m: BubbleMetrics, color: string): CSSProperties {
  return {
    ...TEXT_RESET,
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: m.labelFontSize,
    lineHeight: `${m.labelLineHeight}px`,
    height: m.labelLineHeight,
    fontWeight: 600,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    color,
    textShadow: '0 0 6px rgba(255, 255, 255, 0.98), 0 0 2px rgba(255, 255, 255, 0.98)',
  };
}

/** Outer pure-white circular cutout ring that carves a crisp circular notch out of the speech pill corner. */
export function notchedAvatarRingStyle(size: number, ring: number, left: number, top: number, zIndex: number): CSSProperties {
  return {
    position: 'absolute',
    left,
    top,
    width: size + ring * 2,
    height: size + ring * 2,
    borderRadius: 9999,
    background: '#FFFFFF',
    padding: ring,
    boxSizing: 'border-box',
    zIndex,
  };
}

/** Inner studio-tinted avatar circle paired with `mixBlendMode: multiply` portraits so white backgrounds read crisply. */
export function notchedAvatarInnerStyle(bubbleFill: string): CSSProperties {
  return {
    position: 'relative',
    display: 'block',
    width: '100%',
    height: '100%',
    borderRadius: 9999,
    overflow: 'hidden',
    background: `color-mix(in srgb, ${bubbleFill} 46%, #FFFFFF)`,
    isolation: 'isolate',
  };
}

/** The pill's box and text. `width` is the measured shrink-wrapped width (omit while measuring). */
export function pillStyle(
  m: BubbleMetrics,
  locale: Locale,
  fill: string,
  color: string,
  width?: number,
  radius?: number,
  verticalPad?: { top: number; bottom: number },
): CSSProperties {
  const padding = verticalPad
    ? `${verticalPad.top}px ${m.padX}px ${verticalPad.bottom}px ${m.padX}px`
    : `${m.padY}px ${m.padX}px`;
  return {
    ...TEXT_RESET,
    ...localeTextStyle(locale),
    display: 'block',
    fontSize: m.fontSize,
    lineHeight: `${m.lineHeight}px`,
    fontWeight: 400,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    textWrap: 'balance',
    color,
    background: fill,
    padding,
    borderRadius: radius ?? m.radiusCap,
    width,
    maxWidth: width === undefined ? '100%' : undefined,
  } as CSSProperties;
}
