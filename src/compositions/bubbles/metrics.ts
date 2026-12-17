import type { FormatId } from '../../engine/schema';

/** POC bubble type scale per format, in 1080p canvas px. */
export const BUBBLE_FONT_SIZE: Record<FormatId, number> = { '9x16': 46, '16x9': 34, '4x5': 42 };
/** Equidistant vertical gap between consecutive turns from different speakers, in 1080p canvas px. */
export const BUBBLE_TURN_GAP: Record<FormatId, number> = { '9x16': 36, '16x9': 28, '4x5': 32 };
export const BUBBLE_LINE_HEIGHT = 1.22;

export interface BubbleMetrics {
  fontSize: number;
  /** Line height in px. */
  lineHeight: number;
  padX: number;
  padY: number;
  /** Corner radius cap (1.35 × line height); pills use min(height / 2, cap). */
  radiusCap: number;
  /** Vertical gap between stacked bubbles from the same speaker. */
  stackGap: number;
  /** Equidistant vertical gap between consecutive turns from different speakers. */
  turnGap: number;
  /** Reveal starts this many px below the resting position. */
  rise: number;
  labelFontSize: number;
  labelLineHeight: number;
  labelGap: number;
  /** Label offset from the bubble's aligned edge (lines up with the text). */
  labelInset: number;
  /** Circular owner portrait diameter shown inline inside the speaker label chip. */
  labelAvatarSize: number;
  /** Horizontal gap between the inline owner portrait and the speaker label text. */
  labelAvatarGap: number;
  /** Circular human-owner portrait diameter in the notched top-left corner badge. */
  notchOwnerSize: number;
  /** Pure-white cutout halo thickness around the circular owner badge. */
  notchRing: number;
  /** How deep the inner owner portrait circle dips into the top-left corner of the speech pill. */
  notchDip: number;
  /** Horizontal breathing room between the owner badge's outer white halo and the inline speaker label. */
  notchLabelGapX: number;
  /** Vertical clearance between the inline speaker label and the speech pill's top edge. */
  notchLabelGapY: number;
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
  const labelFontSize = Math.round(fontSize * 0.78);
  const labelLineHeight = Math.round(labelFontSize * 1.2);
  const notchOwnerSize = Math.round(fontSize * 1.85);
  const notchRing = Math.max(4, Math.round(fontSize * 0.145));
  const notchDip = Math.round(notchOwnerSize * 0.36);
  const dotSize = fontSize * 0.26;
  const dotGap = fontSize * 0.2;
  return {
    fontSize,
    lineHeight,
    padX,
    padY,
    radiusCap: 1.35 * lineHeight,
    stackGap: Math.round(fontSize * 0.45),
    turnGap: BUBBLE_TURN_GAP[format],
    rise: fontSize * 0.5,
    labelFontSize,
    labelLineHeight,
    labelGap: Math.round(fontSize * 0.18),
    labelInset: padX,
    labelAvatarSize: Math.round(labelLineHeight * 1.44),
    labelAvatarGap: Math.round(labelFontSize * 0.36),
    notchOwnerSize,
    notchRing,
    notchDip,
    notchLabelGapX: Math.round(fontSize * 0.14),
    notchLabelGapY: Math.round(fontSize * 0.14),
    typingWidth: 2 * fontSize * 0.7 + 3 * dotSize + 2 * dotGap,
    typingHeight: lineHeight + 2 * padY,
    dotSize,
    dotGap,
  };
}

export function pillRadius(width: number, height: number, m: BubbleMetrics): number {
  return Math.max(0, Math.min(height / 2, width / 2, m.radiusCap));
}
