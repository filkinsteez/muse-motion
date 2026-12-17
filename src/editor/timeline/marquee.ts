/** A rectangle in timeline-content pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Something a marquee can select: a phone clip (its block or one of its pills), or a cue line of one beat's conversation. */
export type MarqueeTarget =
  | { kind: 'overlay'; id: string; box: Box }
  | { kind: 'line'; beatId: string; conversationId: string; lineId: string; box: Box };

export type MarqueeKind = MarqueeTarget['kind'];

/** What a marquee selects: phones, or the cue lines of one beat's conversation (selections can't mix the two). */
export type MarqueeSelection =
  | { kind: 'overlay'; ids: string[]; primaryId: string }
  | { kind: 'line'; beatId: string; conversationId: string; lineIds: string[] };

/** The selection a shift-marquee adds to. */
export interface MarqueeBase {
  overlayIds: readonly string[];
  primaryOverlayId?: string;
  lines?: { beatId?: string; conversationId: string; lineIds: readonly string[] };
}

/** Where the device lanes end and the cue lanes begin, in content pixels. */
export interface MarqueeZones {
  overlaysBottom: number;
  linesTop: number;
}

export function boxFromPoints(a: Point, b: Point): Box {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}

/** Keeps a box inside the content (so it never grows the scroll area); a non-positive size leaves that axis alone. */
export function clampBox(box: Box, width: number, height: number): Box {
  const clampX = (x: number) => (width > 0 ? Math.max(0, Math.min(width, x)) : x);
  const clampY = (y: number) => (height > 0 ? Math.max(0, Math.min(height, y)) : y);
  return { left: clampX(box.left), top: clampY(box.top), right: clampX(box.right), bottom: clampY(box.bottom) };
}

/** Whether two boxes overlap or touch. */
export function boxesTouch(a: Box, b: Box): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

export function marqueeHits(box: Box, targets: readonly MarqueeTarget[]): MarqueeTarget[] {
  return targets.filter((t) => boxesTouch(box, t.box));
}

/** The kind of track a marquee started on: device lanes, cue lanes, or neither (the beats track). */
export function marqueeStartKind(y: number, zones: MarqueeZones): MarqueeKind | undefined {
  if (y < zones.overlaysBottom) return 'overlay';
  if (y >= zones.linesTop) return 'line';
  return undefined;
}

function pushUnique(list: string[], id: string): void {
  if (!list.includes(id)) list.push(id);
}

/**
 * Turns marquee hits into one selection. Phones and cue lines can't be selected together, so when both are hit the
 * kind of track the drag started on wins; otherwise the kind with more hits (phones on a tie). Cue lines only select
 * within one beat's conversation: the one with the most hits. `base` (shift-marquee) is kept and added to when it's
 * the same kind. Null when nothing was hit.
 */
export function resolveMarqueeSelection(
  hits: readonly MarqueeTarget[],
  prefer?: MarqueeKind,
  base?: MarqueeBase,
): MarqueeSelection | null {
  const overlayIds: string[] = [];
  const scopes = new Map<string, { beatId: string; conversationId: string; lineIds: string[] }>();
  for (const hit of hits) {
    switch (hit.kind) {
      case 'overlay':
        pushUnique(overlayIds, hit.id);
        break;
      case 'line': {
        const key = `${hit.beatId}\u0000${hit.conversationId}`;
        let scope = scopes.get(key);
        if (!scope) {
          scope = { beatId: hit.beatId, conversationId: hit.conversationId, lineIds: [] };
          scopes.set(key, scope);
        }
        pushUnique(scope.lineIds, hit.lineId);
        break;
      }
      default: {
        const unhandled: never = hit;
        throw new Error(`Unknown marquee target: ${String(unhandled)}`);
      }
    }
  }
  let lines: { beatId: string; conversationId: string; lineIds: string[] } | undefined;
  for (const scope of scopes.values()) {
    if (!lines || scope.lineIds.length > lines.lineIds.length) lines = scope;
  }
  const counts: Record<MarqueeKind, number> = { overlay: overlayIds.length, line: lines?.lineIds.length ?? 0 };
  if (counts.overlay === 0 && counts.line === 0) return null;
  const kind: MarqueeKind = prefer && counts[prefer] > 0 ? prefer : counts.line > counts.overlay ? 'line' : 'overlay';

  switch (kind) {
    case 'overlay': {
      const ids: string[] = [];
      for (const id of [...(base?.overlayIds ?? []), ...overlayIds]) pushUnique(ids, id);
      const primaryId = base?.primaryOverlayId && ids.includes(base.primaryOverlayId) ? base.primaryOverlayId : overlayIds[0]!;
      return { kind, ids, primaryId };
    }
    case 'line': {
      const scope = lines!;
      const prior = base?.lines;
      const sameScope = !!prior && prior.conversationId === scope.conversationId && (prior.beatId === undefined || prior.beatId === scope.beatId);
      const lineIds: string[] = [];
      for (const id of [...(sameScope ? prior.lineIds : []), ...scope.lineIds]) pushUnique(lineIds, id);
      return { kind, beatId: scope.beatId, conversationId: scope.conversationId, lineIds };
    }
    default: {
      const unhandled: never = kind;
      throw new Error(`Unknown marquee kind: ${String(unhandled)}`);
    }
  }
}

/**
 * Auto-scroll speed (px per animation frame) for a pointer at `pos` in a viewport spanning `min`…`max`: zero in the
 * middle, ramping up inside the `edge` band, full speed at and past the viewport edge.
 */
export function edgeScrollSpeed(pos: number, min: number, max: number, edge = 32, maxSpeed = 18): number {
  if (max - min <= edge * 2) return 0;
  if (pos < min + edge) return -maxSpeed * Math.min(1, (min + edge - pos) / edge);
  if (pos > max - edge) return maxSpeed * Math.min(1, (pos - (max - edge)) / edge);
  return 0;
}
