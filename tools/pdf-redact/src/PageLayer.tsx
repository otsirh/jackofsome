import { takeHold, useMessages } from '@jackofsome/kit';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { clipTo, corners, dragCorner, moveWithin, rectFrom, type Box, type Point, type Rect, type Size } from './boxes.ts';
import { messages } from './messages.ts';
import css from './pdf-redact.module.css';

interface Props {
  /** Of the page, in points. */
  size: Size;
  /** CSS pixels for a point. */
  scale: number;
  /** The boxes of this page. */
  boxes: Box[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (rect: Rect) => void;
  /** `live` marks the follow-up steps of one drag, which undo as a single change. */
  onChange: (id: string, rect: Rect, live: boolean) => void;
  onRemove: (id: string) => void;
}

/** How long a finger has to rest before it draws: moving it at once means scrolling. */
const HOLD = 300;
/** In CSS pixels: a pointer that has gone less far has not moved. */
const SLIP = 5;
/** And a box smaller than this, either way, is a slip of the hand. */
const SMALLEST = 4;

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

interface Gesture {
  /** The finger has rested for long enough. */
  begin?: () => void;
  move: (to: Point) => void;
  /** `given up`: the browser took the finger for scrolling, or Esc was pressed. */
  end: (givenUp: boolean) => void;
}

/** Lies over a page: draws its boxes and turns the pointer into new ones. */
export function PageLayer({ size, scale, boxes, selected, onSelect, onAdd, onChange, onRemove }: Props) {
  const t = useMessages(messages);
  const layer = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  /** The box under the pointer right now. It is see-through for as long, to show what it covers. */
  const [moving, setMoving] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  /** A finger is drawing or dragging, and the page must not scroll away under it. */
  const held = useRef(false);
  // Listening from the start and not only once a finger has rested: a browser settles when a touch
  // begins whether its moves can be held back, by who is listening then. A listener added later
  // comes too late in Safari, and the page scrolls away under the box that is being drawn.
  useEffect(() => {
    const element = layer.current!;
    const onTouchMove = (move: TouchEvent) => {
      if (held.current) move.preventDefault();
    };
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => element.removeEventListener('touchmove', onTouchMove);
  }, []);

  const at = (event: { clientX: number; clientY: number }): Point => {
    const box = layer.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  };

  /** Follows a pointer from the press until it is let go. Told to `wait`, only after it has rested in place. */
  const follow = (event: ReactPointerEvent, wait: boolean, gesture: Gesture) => {
    if (event.button !== 0 || !event.isPrimary) return;
    stop.current?.();
    const { pointerId, clientX, clientY } = event;
    let ready = !wait;
    let moved = false;
    held.current = ready;
    if (ready) takeHold();
    const hold = wait ? window.setTimeout(() => {
      held.current = ready = true;
      takeHold();
      gesture.begin?.();
    }, HOLD) : 0;

    const finish = (givenUp: boolean) => {
      clearTimeout(hold);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      stop.current = null;
      held.current = false;
      gesture.end(givenUp);
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      // The button was let go where the page could not see it, over another window for one.
      if (move.pointerType === 'mouse' && (move.buttons & 1) === 0) return finish(false);
      const far = Math.hypot(move.clientX - clientX, move.clientY - clientY) >= SLIP;
      if (!ready) {
        if (far) finish(true); // Moved before the hold was over: this is scrolling.
        return;
      }
      if (!moved && !far) return;
      moved = true;
      gesture.move(at(move));
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId === pointerId) finish(false);
    };
    const onCancel = (cancel: PointerEvent) => {
      if (cancel.pointerId === pointerId) finish(true);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return;
      key.stopPropagation();
      finish(true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    stop.current = () => finish(true);
  };

  const startDrawing = (event: ReactPointerEvent) => {
    if (event.target !== event.currentTarget) return;
    const from = at(event);
    let rect: Rect | null = null;
    const show = (next: Rect) => setDraft((rect = next));
    follow(event, event.pointerType === 'touch', {
      // A dot where the box starts tells the finger that it may go.
      begin: () => show({ ...from, width: 0, height: 0 }),
      move: (to) => show(clipTo(rectFrom(from, to), size)),
      end: (givenUp) => {
        setDraft(null);
        if (givenUp) return;
        if (rect && rect.width * scale >= SMALLEST && rect.height * scale >= SMALLEST) onAdd(rect);
        else onSelect(null);
      },
    });
  };

  const startMoving = (event: ReactPointerEvent, box: Box) => {
    // A finger on a box that is not selected scrolls the page. A tap selects the box.
    if (event.pointerType === 'touch' && box.id !== selected) return;
    onSelect(box.id);
    const from = at(event);
    let live = false;
    follow(event, false, {
      move: (to) => {
        onChange(box.id, moveWithin(box, to.x - from.x, to.y - from.y, size), live);
        live = true;
        setMoving(box.id);
      },
      end: () => setMoving(null),
    });
  };

  const startResizing = (event: ReactPointerEvent, box: Box, corner: number) => {
    event.stopPropagation(); // The box under the handle would take it for a move.
    let live = false;
    follow(event, false, {
      move: (to) => {
        const next = dragCorner(box, corner, to, size);
        if (next.width * scale < SMALLEST || next.height * scale < SMALLEST) return;
        onChange(box.id, next, live);
        live = true;
        setMoving(box.id);
      },
      end: () => setMoving(null),
    });
  };

  const onBoxKey = (event: ReactKeyboardEvent, box: Box) => {
    const arrow = event.target === event.currentTarget ? ARROWS[event.key] : undefined;
    const step = event.shiftKey ? 10 : 1;
    if (arrow) onChange(box.id, moveWithin(box, arrow.x * step, arrow.y * step, size), event.repeat);
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove(box.id);
    else return;
    event.preventDefault();
  };

  const onHandleKey = (event: ReactKeyboardEvent, box: Box, corner: number) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const from = corners(box)[corner]!;
    const opposite = corners(box)[(corner + 2) % 4]!;
    const to = { x: from.x + arrow.x * step, y: from.y + arrow.y * step };
    // Not past the opposite corner: the handle would then be another corner than the one in hand.
    if (Math.sign(to.x - opposite.x) !== Math.sign(from.x - opposite.x) || Math.sign(to.y - opposite.y) !== Math.sign(from.y - opposite.y)) return;
    onChange(box.id, dragCorner(box, corner, to, size), event.repeat);
  };

  const place = ({ x, y, width, height }: Rect) => ({ left: x * scale, top: y * scale, width: width * scale, height: height * scale });

  return (
    <div ref={layer} className={css.layer} onPointerDown={startDrawing} onContextMenu={(event) => event.preventDefault()}>
      {boxes.map((box) => (
        <div
          key={box.id}
          className={css.box}
          data-box={box.id}
          data-selected={box.id === selected || undefined}
          data-moving={box.id === moving || undefined}
          style={place(box)}
          tabIndex={0}
          role="group"
          aria-label={t.box}
          onFocus={(event) => event.target === event.currentTarget && onSelect(box.id)}
          onClick={() => onSelect(box.id)}
          onPointerDown={(event) => startMoving(event, box)}
          onKeyDown={(event) => onBoxKey(event, box)}
        >
          {box.id === selected && corners(box).map((_, corner) => (
            <button
              key={corner}
              type="button"
              className={css.handle}
              data-corner={corner}
              aria-label={t.resize}
              title={t.resize}
              onPointerDown={(event) => startResizing(event, box, corner)}
              onKeyDown={(event) => onHandleKey(event, box, corner)}
            />
          ))}
        </div>
      ))}
      {draft && <div className={css.draft} style={place(draft)} />}
    </div>
  );
}
