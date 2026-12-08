import type { CSSProperties } from 'react';
import type { Anchor, Locale } from '../../engine/schema';
import { FONT_STACK, localeTextStyle } from '../../styles/text';
import type { BubbleMetrics } from './metrics';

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

export function labelStyle(m: BubbleMetrics, align: Anchor['align'], color: string): CSSProperties {
  return {
    ...TEXT_RESET,
    display: 'block',
    fontSize: m.labelFontSize,
    lineHeight: `${m.labelLineHeight}px`,
    height: m.labelLineHeight,
    fontWeight: 600,
    letterSpacing: '0.01em',
    whiteSpace: 'nowrap',
    color,
    paddingLeft: align === 'left' ? m.labelInset : 0,
    paddingRight: align === 'right' ? m.labelInset : 0,
    marginBottom: m.labelGap,
  };
}

/** The pill's box and text. `width` is the measured shrink-wrapped width (omit while measuring). */
export function pillStyle(m: BubbleMetrics, locale: Locale, fill: string, color: string, width?: number, radius?: number): CSSProperties {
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
    padding: `${m.padY}px ${m.padX}px`,
    borderRadius: radius ?? m.radiusCap,
    width,
    maxWidth: width === undefined ? '100%' : undefined,
  } as CSSProperties;
}
