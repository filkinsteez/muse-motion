/** How a pointer drag ended: a normal release, or an interruption that should not count as a click. */
export type DragEnd = 'up' | 'cancel' | 'lost' | 'blur' | 'released';

export interface PointerDragOptions {
  /** Each move while the primary button is still down. */
  onMove: (ev: PointerEvent) => void;
  /** Runs exactly once, however the drag ends; `ev` is the pointerup when it ended normally. */
  onEnd?: (how: DragEnd, ev?: PointerEvent) => void;
}

/**
 * Follows a pointer drag that started on `el` until the button is released, however that happens: pointerup or
 * pointercancel (on the element or anywhere in the window), lost pointer capture, the window losing focus, or a move
 * that arrives with the primary button already up (which ends the drag without moving). A missed release would
 * otherwise leave the move handler attached, so whatever was dragged keeps following the cursor. Returns a function
 * that ends the drag early.
 */
export function trackPointerDrag(el: Element, pointerId: number, { onMove, onEnd }: PointerDragOptions): () => void {
  let done = false;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // the pointer is already gone; the window listeners still end the drag
  }

  const finish = (how: DragEnd, ev?: PointerEvent) => {
    if (done) return;
    done = true;
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    window.removeEventListener('blur', onBlur);
    el.removeEventListener('lostpointercapture', onLost);
    try {
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // already released
    }
    onEnd?.(how, ev);
  };

  const mine = (ev: Event) => (ev as PointerEvent).pointerId === pointerId;
  const onPointerMove = (ev: PointerEvent) => {
    if (!mine(ev)) return;
    if ((ev.buttons & 1) === 0) finish('released');
    else onMove(ev);
  };
  const onPointerUp = (ev: PointerEvent) => {
    if (mine(ev)) finish('up', ev);
  };
  const onPointerCancel = (ev: PointerEvent) => {
    if (mine(ev)) finish('cancel', ev);
  };
  const onLost = (ev: Event) => {
    if (mine(ev)) finish('lost');
  };
  const onBlur = () => finish('blur');

  // capture-phase window listeners see events aimed at `el` too, and keep working if capture was never granted
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerCancel, true);
  window.addEventListener('blur', onBlur);
  el.addEventListener('lostpointercapture', onLost);
  return () => finish('cancel');
}
