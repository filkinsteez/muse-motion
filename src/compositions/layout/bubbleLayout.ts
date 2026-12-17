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

/**
 * Places every line's bubble block (speaker label + pill) for one format. Pure and deterministic.
 *
 * - A manual `positions[format]` is used as-is (top-left), unclamped.
 * - Otherwise the block takes its horizontal column from its speaker's anchor and flows chronologically
 *   in `(inFrame, index)` order:
 *   - First on-screen bubble (no earlier bubble still visible) starts at its speaker anchor's `y`.
 *   - Consecutive bubble from the same speaker stacks below by `stackGap` (tight paired follow-up).
 *   - Turn switch to a different speaker stacks below by `turnGap` (exact equidistant turn-spacing
 *     across opposite columns as well as stacked portrait layouts).
 * - Layout is computed across ALL lines of the beat together (independent of current frame) and
 *   lines never move once placed, guaranteeing zero mid-beat jumps. Lines without a size are skipped.
 */
export function layoutBubbles(args: { lines: ResolvedLine[]; sizes: BubbleSize[]; format: FormatSpec; participants: Participant[] }): Record<string, Rect> {
  const { lines, sizes, format, participants } = args;
  const safe = formatSafeRect(format);
  const { stackGap, turnGap } = bubbleMetrics(format.id);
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
      if (onScreen.length > 0) {
        y = -Infinity;
        for (const p of onScreen) {
          const minGap = p.line.speaker.id === line.speaker.id ? stackGap : turnGap;
          y = Math.max(y, p.rect.y + p.rect.height + minGap);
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
