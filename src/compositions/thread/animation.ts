import { ROW_REVEAL_FRAMES, TYPING_LEAD_FRAMES } from '../../engine/defaults.js';
import { EASINGS, clamp } from '../../engine/easing.js';
import { ANIMATION, LIST, SHEET } from './tokens.js';

// Linear 0..1 progress where the element is already partly visible on `start` itself
// and fully settled on `start + duration - 1`.
export function revealT(frame: number, start: number, duration: number): number {
  if (duration <= 1) return frame >= start ? 1 : 0;
  return clamp((frame - start + 1) / duration, 0, 1);
}

export interface TimedLine {
  inFrame: number;
  typing: boolean;
}

export interface RowAnimation {
  visible: boolean;
  opacity: number;
  shiftY: number;
  typing: boolean;
  typingElapsed: number;
  bodyOpacity: number;
  bodyShiftY: number;
}

const HIDDEN_ROW: RowAnimation = {
  visible: false,
  opacity: 0,
  shiftY: ANIMATION.rowShiftPx,
  typing: false,
  typingElapsed: 0,
  bodyOpacity: 0,
  bodyShiftY: 0,
};

const rowEase = EASINGS[ANIMATION.rowEasing];

export function typingStartFrame(line: TimedLine): number | undefined {
  return line.typing ? line.inFrame - TYPING_LEAD_FRAMES : undefined;
}

// The row (avatar + header) enters at the typing start when there is one, else at inFrame.
// With typing, the dots hold the body slot until inFrame, then the body text enters on its own.
export function rowAnimation(line: TimedLine, frame: number): RowAnimation {
  const start = typingStartFrame(line) ?? line.inFrame;
  if (frame < start) return HIDDEN_ROW;
  const e = rowEase(revealT(frame, start, ROW_REVEAL_FRAMES));
  const row = { visible: true, opacity: e, shiftY: ANIMATION.rowShiftPx * (1 - e) };
  if (frame < line.inFrame) {
    return { ...row, typing: true, typingElapsed: frame - start, bodyOpacity: 0, bodyShiftY: 0 };
  }
  if (!line.typing) return { ...row, typing: false, typingElapsed: 0, bodyOpacity: 1, bodyShiftY: 0 };
  const b = rowEase(revealT(frame, line.inFrame, ROW_REVEAL_FRAMES));
  return { ...row, typing: false, typingElapsed: 0, bodyOpacity: b, bodyShiftY: ANIMATION.rowShiftPx * (1 - b) };
}

// The footer starts once the last line has finished its reveal.
export function footerStartFrame(lines: readonly TimedLine[]): number {
  if (lines.length === 0) return 0;
  return Math.max(...lines.map((l) => l.inFrame)) + ROW_REVEAL_FRAMES;
}

export function footerOpacity(frame: number, start: number): number {
  return rowEase(revealT(frame, start, ROW_REVEAL_FRAMES));
}

export function scrollFrames(fps: number): number {
  return Math.max(1, Math.round(ANIMATION.scrollSeconds * fps));
}

export interface ScrollGeometry {
  viewportHeight: number;
  topInset: number;
  paddingBottom: number;
}

export const THREAD_SCROLL_GEOMETRY: ScrollGeometry = {
  viewportHeight: SHEET.height,
  topInset: LIST.topInset,
  paddingBottom: LIST.paddingBottom,
};

// `bottom` is in list coordinates (list padding included); the list's top sits at topInset - scroll.
export function scrollTarget(bottom: number, geo: ScrollGeometry): number {
  return Math.max(0, geo.topInset + bottom + geo.paddingBottom - geo.viewportHeight);
}

export interface ScrollStop {
  frame: number;
  bottom: number;
}

// Pure function of the frame: replays every stop up to `frame`, easing from wherever the previous
// segment was when the next stop began, so close stops stay continuous. Never scrolls back up.
export function scrollAt(frame: number, stops: readonly ScrollStop[], duration: number, geo: ScrollGeometry): number {
  const ease = EASINGS[ANIMATION.scrollEasing];
  const sorted = [...stops].sort((a, b) => a.frame - b.frame);
  let from = 0;
  let to = 0;
  let segStart: number | null = null;
  const valueAt = (f: number) => (segStart === null ? to : from + (to - from) * ease(revealT(f, segStart, duration)));
  for (const stop of sorted) {
    if (stop.frame > frame) break;
    from = valueAt(stop.frame - 1);
    to = Math.max(to, scrollTarget(stop.bottom, geo));
    segStart = stop.frame;
  }
  return valueAt(frame);
}

export interface MeasuredBox {
  top: number;
  height: number;
}

export interface ThreadLayout {
  rows: MeasuredBox[];
  footer: MeasuredBox | null;
}

export function buildScrollStops(
  lines: readonly TimedLine[],
  layout: ThreadLayout,
  typingRowHeight: number,
  footerStart: number | null,
): ScrollStop[] {
  const stops: ScrollStop[] = [];
  lines.forEach((line, i) => {
    const box = layout.rows[i];
    if (!box) return;
    const typingStart = typingStartFrame(line);
    if (typingStart !== undefined && typingStart < line.inFrame) {
      stops.push({ frame: typingStart, bottom: box.top + Math.min(typingRowHeight, box.height) });
    }
    stops.push({ frame: line.inFrame, bottom: box.top + box.height });
  });
  if (layout.footer && footerStart !== null) {
    stops.push({ frame: footerStart, bottom: layout.footer.top + layout.footer.height });
  }
  return stops;
}

export interface DotState {
  opacity: number;
  offsetY: number;
}

// Same wave as the scene bubbles' TypingIndicator so both typing cues read alike.
export function typingDot(elapsedFrames: number, index: number, fps: number): DotState {
  const period = Math.max(1, Math.round(fps * ANIMATION.typingPeriodSeconds));
  const s = 0.5 + 0.5 * Math.sin((2 * Math.PI * elapsedFrames) / period - (index * Math.PI) / 3);
  return { opacity: 0.3 + 0.7 * s, offsetY: -s * ANIMATION.typingDotSize * ANIMATION.typingDotLift };
}
