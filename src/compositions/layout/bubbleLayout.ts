import { getAnchor, TYPING_LEAD_FRAMES } from '../../engine/defaults';
import type { FormatSpec } from '../../engine/formats';
import type { Anchor, Frame, Participant, Rect } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { bubbleMetrics } from '../bubbles/metrics';

export interface BubbleSize { lineId: string; width: number; height: number }

interface Placed { line: ResolvedLine; rect: Rect; from: Frame; to: Frame }

/** First frame (beat-relative) a line occupies the screen, including its typing lead. */
export function lineVisibleFrom(line: Pick<ResolvedLine, 'inFrame' | 'typing'>): Frame {
  return line.typing ? line.inFrame - TYPING_LEAD_FRAMES : line.inFrame;
}

/** Anchor for a line's speaker; the anchor index is the speaker's position in `participants`. */
export function speakerAnchor(line: Pick<ResolvedLine, 'speaker'>, participants: Participant[], format: FormatSpec): Anchor {
  const index = participants.findIndex((p) => p.id === line.speaker.id);
  if (index >= 0) return getAnchor(participants[index], index, format);
  return getAnchor(line.speaker, participants.length, format);
}

export function formatSafeRect(format: FormatSpec): Rect {
  const { width, height, safe } = format;
  return { x: safe.left, y: safe.top, width: width - safe.left - safe.right, height: height - safe.top - safe.bottom };
}

/** Rects closer than `gap` on both axes count as colliding. */
function collides(a: Rect, b: Rect, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

/**
 * Places every line's bubble block (speaker label + pill) for one format. Pure and deterministic.
 *
 * - A manual `positions[format]` is used as-is (top-left), unclamped.
 * - Otherwise the block sits at its speaker's anchor. If bubbles from the same speaker are still on screen,
 *   it stacks below the lowest of them; then it moves down past any other on-screen bubble it would collide
 *   with, and is clamped inside the safe rect.
 * - Lines are placed in (inFrame, index) order and never move once placed, so a bubble keeps its position
 *   for its whole lifetime. Lines without a size are skipped.
 */
export function layoutBubbles(args: { lines: ResolvedLine[]; sizes: BubbleSize[]; format: FormatSpec; participants: Participant[] }): Record<string, Rect> {
  const { lines, sizes, format, participants } = args;
  const safe = formatSafeRect(format);
  const gap = bubbleMetrics(format.id).stackGap;
  const sizeById = new Map(sizes.map((s) => [s.lineId, s]));
  const ordered = lines
    .map((line, order) => ({ line, order }))
    .sort((a, b) => a.line.inFrame - b.line.inFrame || a.line.index - b.line.index || a.order - b.order)
    .map(({ line }) => line);

  const placed: Placed[] = [];
  const rects: Record<string, Rect> = {};

  for (const line of ordered) {
    const size = sizeById.get(line.id);
    if (!size) continue;
    const from = lineVisibleFrom(line);
    const to = line.outFrame;
    const width = size.width;
    const height = size.height;
    let rect: Rect;

    const manual = line.positions?.[format.id];
    if (manual) {
      rect = { x: Math.round(manual.x), y: Math.round(manual.y), width, height };
    } else {
      const anchor = speakerAnchor(line, participants, format);
      const onScreen = placed.filter((p) => p.from < to && from < p.to);

      let x = anchor.align === 'left' ? anchor.x : anchor.align === 'right' ? anchor.x - width : anchor.x - width / 2;
      x = Math.max(safe.x, Math.min(x, safe.x + safe.width - width));

      let y = anchor.y;
      for (const p of onScreen) {
        if (p.line.speaker.id === line.speaker.id) y = Math.max(y, p.rect.y + p.rect.height + gap);
      }

      let moved = true;
      while (moved) {
        moved = false;
        for (const p of onScreen) {
          if (collides({ x, y, width, height }, p.rect, gap)) {
            y = p.rect.y + p.rect.height + gap;
            moved = true;
          }
        }
      }

      y = Math.max(safe.y, Math.min(y, safe.y + safe.height - height));
      rect = { x: Math.round(x), y: Math.round(y), width, height };
    }

    rects[line.id] = rect;
    placed.push({ line, rect, from, to });
  }

  return rects;
}
