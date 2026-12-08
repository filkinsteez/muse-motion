import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackPointerDrag, type DragEnd } from './pointerDrag';

function pointer(type: string, init: { pointerId?: number; buttons?: number; clientX?: number } = {}): Event {
  const options = { bubbles: true, cancelable: true, buttons: init.buttons ?? 0, clientX: init.clientX ?? 0, pointerId: init.pointerId ?? 1 };
  const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, options) : new MouseEvent(type, options);
  if ((ev as PointerEvent).pointerId !== options.pointerId) Object.defineProperty(ev, 'pointerId', { value: options.pointerId });
  return ev;
}

function start() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const moves: number[] = [];
  const ends: DragEnd[] = [];
  const stop = trackPointerDrag(el, 1, { onMove: (ev) => moves.push(ev.clientX), onEnd: (how) => ends.push(how) });
  const move = (clientX: number, buttons = 1, pointerId = 1) => el.dispatchEvent(pointer('pointermove', { clientX, buttons, pointerId }));
  return { el, moves, ends, move, stop };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('trackPointerDrag', () => {
  it('follows moves while the button is held and ends once on release', () => {
    const d = start();
    d.move(10);
    d.move(20);
    window.dispatchEvent(pointer('pointerup'));
    d.el.dispatchEvent(pointer('pointerup'));
    d.move(30);
    expect(d.moves).toEqual([10, 20]);
    expect(d.ends).toEqual(['up']);
  });

  it('stops at once when pointer capture is lost', () => {
    const d = start();
    d.move(10);
    d.el.dispatchEvent(pointer('lostpointercapture'));
    d.move(40);
    expect(d.moves).toEqual([10]);
    expect(d.ends).toEqual(['lost']);
  });

  it('stops when the window loses focus', () => {
    const d = start();
    window.dispatchEvent(new Event('blur'));
    d.move(40);
    expect(d.moves).toEqual([]);
    expect(d.ends).toEqual(['blur']);
  });

  it('stops without moving when a move arrives with the button already up', () => {
    const d = start();
    d.move(10);
    d.move(50, 0);
    d.move(60);
    expect(d.moves).toEqual([10]);
    expect(d.ends).toEqual(['released']);
  });

  it('ends on pointercancel and ignores other pointers', () => {
    const d = start();
    d.move(10, 1, 2);
    window.dispatchEvent(pointer('pointerup', { pointerId: 2 }));
    expect(d.ends).toEqual([]);
    d.el.dispatchEvent(pointer('pointercancel'));
    expect(d.moves).toEqual([]);
    expect(d.ends).toEqual(['cancel']);
  });

  it('can be ended early, and leaves no listeners behind', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const d = start();
    d.stop();
    d.stop();
    d.move(10);
    expect(d.ends).toEqual(['cancel']);
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(['blur', 'pointercancel', 'pointermove', 'pointerup']);
    remove.mockRestore();
  });
});
