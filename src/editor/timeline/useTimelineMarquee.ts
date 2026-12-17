import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { select, selectedDeviceOverlayIds, setSelectedLines } from '../actions';
import { getState, type Selection } from '../store';
import { trackPointerDrag } from '../ui/pointerDrag';
import { ensureGroupPreviewFrame } from './deviceOverlayGroupOps';
import {
  boxFromPoints,
  clampBox,
  edgeScrollSpeed,
  marqueeHits,
  marqueeStartKind,
  resolveMarqueeSelection,
  type Box,
  type MarqueeBase,
  type MarqueeSelection,
  type MarqueeTarget,
  type MarqueeZones,
} from './marquee';

/** Pointer travel (px) before a press on empty space becomes a marquee instead of a click. */
const MARQUEE_THRESHOLD = 4;

export interface TimelineMarqueeOptions {
  scrollRef: RefObject<HTMLDivElement | null>;
  targets: readonly MarqueeTarget[];
  zones: MarqueeZones;
  /** Size of the timeline content, so the box never grows the scroll area. */
  contentWidth: number;
  contentHeight: number;
  /** Height of the sticky ruler: vertical auto-scroll starts below it. */
  topInset: number;
}

/** A click on empty timeline space: drops cue / pill selections and narrows a phone group to its primary clip. */
function clickEmptySpace(): void {
  select({ lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
}

function marqueeBase(sel: Selection): MarqueeBase {
  const lineIds = sel.selectedLineIds ?? (sel.lineId ? [sel.lineId] : []);
  return {
    overlayIds: selectedDeviceOverlayIds(sel),
    primaryOverlayId: sel.deviceOverlayId,
    lines: sel.conversationId && lineIds.length > 0 ? { beatId: sel.beatId, conversationId: sel.conversationId, lineIds } : undefined,
  };
}

function applyMarqueeSelection(next: MarqueeSelection | null, base: Selection): void {
  if (!next) {
    select(base, true);
    return;
  }
  switch (next.kind) {
    case 'overlay':
      select({
        deviceOverlayId: next.primaryId,
        deviceOverlayIds: next.ids,
        lineId: undefined,
        punchIn: undefined,
        entrance: undefined,
        poseId: undefined,
      });
      return;
    case 'line':
      setSelectedLines(next.beatId, next.lineIds, next.conversationId);
      return;
    default: {
      const unhandled: never = next;
      throw new Error(`Unknown marquee selection: ${String(unhandled)}`);
    }
  }
}

/**
 * Rubber-band selection on empty timeline space. A press still acts as a click; once the pointer travels a few pixels
 * it draws a box and selects everything it touches live (shift adds to the selection), auto-scrolling near the edges.
 */
export function useTimelineMarquee(options: TimelineMarqueeOptions): {
  box: Box | null;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
} {
  const [box, setBox] = useState<Box | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const content = e.currentTarget;
    const scroller = latest.current.scrollRef.current;
    const additive = e.shiftKey;
    if (!additive) clickEmptySpace();
    e.preventDefault();
    scroller?.focus({ preventScroll: true });

    const base = getState().selection;
    const toContent = (clientX: number, clientY: number): { x: number; y: number } => {
      const r = content.getBoundingClientRect();
      return { x: clientX - r.left, y: clientY - r.top };
    };
    const origin = toContent(e.clientX, e.clientY);
    const prefer = marqueeStartKind(origin.y, latest.current.zones);
    const startX = e.clientX;
    const startY = e.clientY;
    let pointer = { x: startX, y: startY };
    let active = false;
    let appliedKey = '';
    let lastSelection: MarqueeSelection | null = null;
    let raf = 0;

    const refresh = () => {
      const { targets, contentWidth, contentHeight } = latest.current;
      const next = clampBox(
        boxFromPoints(origin, toContent(pointer.x, pointer.y)),
        Math.max(contentWidth, scroller?.clientWidth ?? 0),
        Math.max(contentHeight, scroller?.clientHeight ?? 0),
      );
      setBox(next);
      const selection = resolveMarqueeSelection(marqueeHits(next, targets), prefer, additive ? marqueeBase(base) : undefined);
      const key = JSON.stringify(selection);
      if (key === appliedKey) return;
      appliedKey = key;
      lastSelection = selection;
      applyMarqueeSelection(selection, base);
    };

    const autoScroll = () => {
      raf = 0;
      if (!active || !scroller) return;
      const r = scroller.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const vx = edgeScrollSpeed(pointer.x, r.left, r.right);
      const vy = edgeScrollSpeed(pointer.y, r.top + latest.current.topInset, r.bottom);
      if (vx === 0 && vy === 0) return;
      const { scrollLeft, scrollTop } = scroller;
      scroller.scrollLeft += vx;
      scroller.scrollTop += vy;
      if (scroller.scrollLeft === scrollLeft && scroller.scrollTop === scrollTop) return;
      refresh();
      raf = requestAnimationFrame(autoScroll);
    };

    stopDrag.current = trackPointerDrag(content, e.pointerId, {
      onMove: (ev) => {
        pointer = { x: ev.clientX, y: ev.clientY };
        if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < MARQUEE_THRESHOLD) return;
        active = true;
        refresh();
        if (!raf) raf = requestAnimationFrame(autoScroll);
      },
      onEnd: (how) => {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        stopDrag.current = null;
        setBox(null);
        if (!active) {
          if (additive && how === 'up') clickEmptySpace();
          return;
        }
        const picked: MarqueeSelection | null = lastSelection;
        if (picked?.kind === 'overlay') ensureGroupPreviewFrame(picked.ids, picked.primaryId);
      },
    });
  };

  return { box, onPointerDown };
}
