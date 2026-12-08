import type { FormatId } from '../../engine/schema';

/** POC bubble type scale per format, in 1080p canvas px. */
export const BUBBLE_FONT_SIZE: Record<FormatId, number> = { '9x16': 46, '16x9': 34, '4x5': 42 };
export const BUBBLE_LINE_HEIGHT = 1.22;

export interface BubbleMetrics {
  fontSize: number;
  /** Line height in px. */
  lineHeight: number;
  padX: number;
  padY: number;
  /** Corner radius cap (1.35 × line height); pills use min(height / 2, cap). */
  radiusCap: number;
  /** Vertical gap between stacked bubbles. */
  stackGap: number;
  /** Reveal starts this many px below the resting position. */
  rise: number;
  labelFontSize: number;
  labelLineHeight: number;
  labelGap: number;
  /** Label offset from the bubble's aligned edge (lines up with the text). */
  labelInset: number;
  typingWidth: number;
  typingHeight: number;
  dotSize: number;
  dotGap: number;
}

export function bubbleMetrics(format: FormatId): BubbleMetrics {
  const fontSize = BUBBLE_FONT_SIZE[format];
  const lineHeight = fontSize * BUBBLE_LINE_HEIGHT;
  const padX = fontSize * 0.95;
  const padY = fontSize * 0.55;
  const labelFontSize = Math.round(fontSize * 0.6);
  const dotSize = fontSize * 0.26;
  const dotGap = fontSize * 0.2;
  return {
    fontSize,
    lineHeight,
    padX,
    padY,
    radiusCap: 1.35 * lineHeight,
    stackGap: Math.round(fontSize * 0.45),
    rise: fontSize * 0.5,
    labelFontSize,
    labelLineHeight: Math.round(labelFontSize * 1.25),
    labelGap: Math.round(fontSize * 0.18),
    labelInset: padX,
    typingWidth: 2 * fontSize * 0.7 + 3 * dotSize + 2 * dotGap,
    typingHeight: lineHeight + 2 * padY,
    dotSize,
    dotGap,
  };
}

export function pillRadius(width: number, height: number, m: BubbleMetrics): number {
  return Math.max(0, Math.min(height / 2, width / 2, m.radiusCap));
}
