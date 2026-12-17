/** An item to place on a lane: `[left, right)` is its drawn extent. */
export interface LaneItem {
  id: string;
  left: number;
  right: number;
}

export interface LaneSlot {
  lane: number;
  left: number;
  right: number;
}

export interface LaneLayout {
  slots: Map<string, LaneSlot>;
  /** 0 when there are no items. */
  laneCount: number;
}

const byExtent = (a: LaneItem, b: LaneItem): number =>
  a.left - b.left || b.right - a.right || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * NLE-style lane packing: items whose drawn extents overlap go to the next free lane, items that don't share one.
 * With `previous`, an item drawn exactly where it was keeps its lane, so dragging one item only ever moves that
 * item between lanes; the others stay put. Items that moved (or a zoom) are packed afresh, and lanes left empty
 * are dropped so the track never keeps a blank row.
 */
export function assignLanes(items: readonly LaneItem[], previous?: ReadonlyMap<string, LaneSlot>): LaneLayout {
  const rows: LaneItem[][] = [];
  const raw = new Map<string, number>();
  const fits = (lane: number, item: LaneItem) => !(rows[lane] ?? []).some((r) => r.left < item.right && item.left < r.right);
  const place = (lane: number, item: LaneItem) => {
    while (rows.length <= lane) rows.push([]);
    rows[lane]!.push(item);
    raw.set(item.id, lane);
  };

  const pending: LaneItem[] = [];
  const kept: { item: LaneItem; lane: number }[] = [];
  for (const item of items) {
    const prev = previous?.get(item.id);
    if (prev && prev.left === item.left && prev.right === item.right) kept.push({ item, lane: prev.lane });
    else pending.push(item);
  }
  kept.sort((a, b) => a.lane - b.lane || byExtent(a.item, b.item));
  for (const { item, lane } of kept) {
    if (fits(lane, item)) place(lane, item);
    else pending.push(item);
  }
  pending.sort(byExtent);
  for (const item of pending) {
    let lane = 0;
    while (!fits(lane, item)) lane++;
    place(lane, item);
  }

  const used = [...new Set(raw.values())].sort((a, b) => a - b);
  const compact = new Map(used.map((lane, i) => [lane, i]));
  const slots = new Map<string, LaneSlot>();
  for (const item of items) {
    slots.set(item.id, { lane: compact.get(raw.get(item.id)!)!, left: item.left, right: item.right });
  }
  return { slots, laneCount: used.length };
}
