import { takeHold } from '@jackofsome/kit';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface Drag {
  ids: ReadonlySet<string>;
  /** Pointer position in the window. */
  x: number;
  y: number;
  /** Position of the item nearest to the pointer, and which side of it. */
  over: number;
  after: boolean;
}

const HOLD = 300;
/** Closer than this to the top or bottom of the window, the page scrolls. */
const EDGE = 90;

/**
 * Dragging in a wrapping grid. The browser's own drag and drop does not work
 * with touch. A finger has to hold first, because moving it means scrolling.
 */
export function useReorder(onDrop: (ids: ReadonlySet<string>, before: number) => void) {
  const grid = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const ended = useRef(0);

  const locate = (x: number, y: number) => {
    let over = 0;
    let after = false;
    let nearest = Infinity;
    [...grid.current!.children].forEach((item, index) => {
      const box = item.getBoundingClientRect();
      // Rows count more: the gap at the end of a row belongs to its last item.
      const distance = Math.hypot(Math.max(box.left - x, 0, x - box.right), 3 * Math.max(box.top - y, 0, y - box.bottom));
      if (distance >= nearest) return;
      nearest = distance;
      over = index;
      const rightToLeft = getComputedStyle(item).direction === 'rtl';
      after = (x > box.left + box.width / 2) !== rightToLeft;
    });
    return { over, after };
  };

  const startDrag = (event: ReactPointerEvent, ids: ReadonlySet<string>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    stop.current?.();
    const touch = event.pointerType === 'touch';
    const { pointerId, clientX, clientY } = event;
    let current: Drag | null = null;
    let [x, y] = [clientX, clientY];
    let frame = 0;

    const update = () => {
      current = { ids, x, y, ...locate(x, y) };
      setDrag(current);
    };
    const scroll = () => {
      const speed = y < EDGE ? y - EDGE : y > innerHeight - EDGE ? y - innerHeight + EDGE : 0;
      if (speed !== 0) {
        window.scrollBy(0, speed / 5);
        update();
      }
      frame = requestAnimationFrame(scroll);
    };
    const begin = () => {
      update();
      frame = requestAnimationFrame(scroll);
    };
    if (!touch) takeHold();
    const hold = touch ? window.setTimeout(() => {
      takeHold();
      begin();
    }, HOLD) : 0;

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      // The button was let go where the page could not see it, over another window for one.
      if (move.pointerType === 'mouse' && (move.buttons & 1) === 0) return finish();
      [x, y] = [move.clientX, move.clientY];
      if (current) return update();
      if (Math.hypot(x - clientX, y - clientY) < 6) return;
      if (touch) finish(); // Moved before the hold was over: this is scrolling.
      else begin();
    };
    const finish = () => {
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKey, true);
      stop.current = null;
      if (current) ended.current = performance.now();
      current = null;
      setDrag(null);
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      const target = current;
      finish();
      if (target) drop.current(target.ids, target.over + (target.after ? 1 : 0));
    };
    const onTouchMove = (move: TouchEvent) => {
      if (current) move.preventDefault(); // Otherwise the page scrolls away under the finger.
    };
    const onKey = (key: KeyboardEvent) => {
      if (!current || key.key !== 'Escape') return;
      key.stopPropagation();
      finish();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('keydown', onKey, true);
    stop.current = finish;
  };

  /** The browser still sends a click after a drag. */
  const justDragged = () => performance.now() - ended.current < 100;

  return { grid, drag, startDrag, justDragged };
}
