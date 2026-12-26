import { useOnePointer } from '@jackofsome/kit';
import { useEffect, useRef, useState } from 'react';

interface Drag {
  ids: ReadonlySet<string>;
  /** Pointer position in the window. */
  x: number;
  y: number;
  /** Position of the item nearest to the pointer, and which side of it. */
  over: number;
  after: boolean;
}

/** In CSS pixels: a mouse or a pen that has gone less far only clicks. */
const SLIP = 6;
/** Closer than this to the top or bottom of the window, the page scrolls. */
const EDGE = 90;

/**
 * Dragging in a wrapping grid. The browser's own drag and drop does not work
 * with touch. A finger has to hold first, because moving it means scrolling.
 */
export function useReorder(onDrop: (ids: ReadonlySet<string>, before: number) => void) {
  const grid = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** The same, as it is by now. */
  const current = useRef<Drag | null>(null);
  /** What the pointer that is down would drag, and where it came down. */
  const pressed = useRef<{ ids: ReadonlySet<string>; x: number; y: number } | null>(null);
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

  const follow = (x: number, y: number) => {
    current.current = { ids: pressed.current!.ids, x, y, ...locate(x, y) };
    setDrag(current.current);
  };
  const letGo = () => {
    if (current.current) ended.current = performance.now();
    current.current = null;
    setDrag(null);
  };
  const startDrag = useOnePointer<[ids: ReadonlySet<string>]>({
    rests: () => true,
    begin: ({ pointerType, clientX: x, clientY: y }, ids) => {
      pressed.current = { ids, x, y };
      // A finger has rested by now, and sees that it may go.
      if (pointerType === 'touch') follow(x, y);
    },
    move: ({ clientX: x, clientY: y }) => {
      const from = pressed.current!;
      if (current.current || Math.hypot(x - from.x, y - from.y) >= SLIP) follow(x, y);
    },
    end: () => {
      const target = current.current;
      letGo();
      if (target) onDrop(target.ids, target.over + (target.after ? 1 : 0));
    },
    drop: letGo,
  });

  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) return;
    const scroll = () => {
      if (!current.current) return;
      const { x, y } = current.current;
      const speed = y < EDGE ? y - EDGE : y > innerHeight - EDGE ? y - innerHeight + EDGE : 0;
      if (speed !== 0) {
        window.scrollBy(0, speed / 5);
        follow(x, y);
      }
      frame = requestAnimationFrame(scroll);
    };
    let frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [isDragging]);

  /** The browser still sends a click after a drag. */
  const justDragged = () => performance.now() - ended.current < 100;

  return { grid, drag, startDrag, justDragged };
}
