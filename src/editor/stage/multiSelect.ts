import type { BubbleBox } from '../../engine/contracts';
import type { FormatId, Line, Project, Rect } from '../../engine/schema';
import { findLine, type LinePositionUpdate } from '../model/edit';

export interface BubbleStart {
  lineId: string;
  x: number;
  y: number;
  rect?: Rect;
}

/** Toggles `id` in or out of a multi-selection array, preserving selection order. */
export function toggleIdInSelection(current: readonly string[], id: string): string[] {
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}

/**
 * Resolves a bubble's current visual rect in frame px.
 * Prefers its explicit manual `positions[formatId]` override over the debounced `bubbleBoxes` probe
 * so rapid consecutive drags and keyboard nudges start right where the bubble visually sits with zero jump.
 */
export function resolvedBubbleRect(line: Line | undefined, formatId: FormatId, fallbackRect: Rect): Rect {
  const pinned = line?.positions?.[formatId];
  if (pinned) {
    return { ...fallbackRect, x: Math.round(pinned.x), y: Math.round(pinned.y) };
  }
  return { ...fallbackRect, x: Math.round(fallbackRect.x), y: Math.round(fallbackRect.y) };
}

/** Returns the tight axis-aligned bounding box enclosing all provided rects, or null if empty. */
export function computeBoundingRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Captures the starting top-left frame px (and full rect when measured) for each selected line
 * in a scene beat, using manual `positions[formatId]` first and falling back to measured `bubbleBoxes`.
 */
export function resolveSelectedBubbleStarts(
  project: Project,
  beatId: string,
  conversationId: string,
  formatId: FormatId,
  lineIds: readonly string[],
  bubbleBoxes: readonly BubbleBox[],
): BubbleStart[] {
  const starts: BubbleStart[] = [];
  for (const lineId of lineIds) {
    const line = findLine(project, conversationId, lineId);
    if (!line) continue;
    const box = bubbleBoxes.find((b) => b.beatId === beatId && b.lineId === lineId);
    if (box) {
      const rect = resolvedBubbleRect(line, formatId, box.rect);
      starts.push({ lineId, x: rect.x, y: rect.y, rect });
      continue;
    }
    const pinned = line.positions?.[formatId];
    if (pinned) {
      starts.push({ lineId, x: Math.round(pinned.x), y: Math.round(pinned.y) });
    }
  }
  return starts;
}

/** Applies the exact same `(dx, dy)` delta to every starting bubble position. */
export function computeGroupMoveUpdates(
  starts: readonly { lineId: string; x: number; y: number }[],
  dx: number,
  dy: number,
): LinePositionUpdate[] {
  return starts.map((s) => ({
    lineId: s.lineId,
    x: Math.round(s.x + dx),
    y: Math.round(s.y + dy),
  }));
}
