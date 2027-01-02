import { belongsToBrowser, useMessages, useTwoClicks } from '@jackofsome/kit';
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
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
  /** `live` is for an arrow key that is held down: all of its steps undo as a single change. */
  onChange: (id: string, rect: Rect, live: boolean) => void;
  onRemove: (id: string) => void;
  /** A corner was set with a click, by this kind of pointer, and the opposite one is awaited, on any of the pages. Null once it is not. */
  waiting: string | null;
  onWait: (by: string | null) => void;
  /** The start of the ids of what the keyboard can do with a box and with a corner. */
  keysId: string;
}

/** In CSS pixels: a pointer that has gone less far has not moved. */
const SLIP = 5;
/** And a box smaller than this, either way, is a slip of the hand. */
const SMALLEST = 4;

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

interface Gesture {
  from: Point;
  /** What is moved, or resized by one of its corners. Without it a new box is drawn. */
  box?: Box;
  corner?: number;
  /** What has come of it so far. */
  rect?: Rect;
}

/** Lies over a page: draws its boxes and turns the pointer into new ones. */
export function PageLayer({ size, scale, boxes, selected, onSelect, onAdd, onChange, onRemove, waiting, onWait, keysId }: Props) {
  const t = useMessages(messages);
  const layer = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  /** What the pointer draws, moves or resizes, as it is by now. Nothing of it counts before it is let go. */
  const [preview, setPreview] = useState<{ id?: string; rect: Rect } | null>(null);

  const at = (event: { clientX: number; clientY: number }): Point => {
    const box = layer.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  };
  const show = (rect: Rect) => {
    gesture.current!.rect = rect;
    setPreview({ id: gesture.current!.box?.id, rect });
  };
  const letGo = () => {
    gesture.current = null;
    setPreview(null);
  };
  const isTooSmall = ({ width, height }: Rect) => width * scale < SMALLEST || height * scale < SMALLEST;

  const { press } = useTwoClicks<[box?: Box, corner?: number]>({
    rests: (box) => !box || box.id !== selected,
    waits: (box) => !box && selected === null,
    isNothing: () => !gesture.current?.rect || isTooSmall(gesture.current.rect),
    onWait(by) {
      // The dot says for every pointer where the box starts, until it goes along with the mouse.
      if (by) show({ ...gesture.current!.from, width: 0, height: 0 });
      onWait(by);
    },
    begin: (event, box, corner) => {
      const from = at(event);
      gesture.current = { from, box, corner };
      if (box) onSelect(box.id);
      // A dot where the box starts tells the finger that it may go.
      else if (event.pointerType === 'touch') show({ ...from, width: 0, height: 0 });
    },
    move: (event) => {
      const { from, box, corner, rect } = gesture.current!;
      const to = at(event);
      if (!rect && Math.hypot(to.x - from.x, to.y - from.y) * scale < SLIP) return;
      if (!box) return show(clipTo(rectFrom(from, to), size));
      if (corner === undefined) return show(moveWithin(box, to.x - from.x, to.y - from.y, size));
      const next = dragCorner(box, corner, to, size);
      if (!isTooSmall(next)) show(next);
    },
    end: () => {
      const { box, rect } = gesture.current!;
      letGo();
      // Delete can be pressed with the box in the hand.
      if (box) return rect && boxes.some(({ id }) => id === box.id) && onChange(box.id, rect, false);
      if (rect && !isTooSmall(rect)) onAdd(rect);
      else onSelect(null);
    },
    tap: () => onSelect(null),
    drop: letGo,
  }, { zooms: true });

  const onBoxKey = (event: ReactKeyboardEvent, box: Box) => {
    if (belongsToBrowser(event)) return;
    const arrow = event.target === event.currentTarget ? ARROWS[event.key] : undefined;
    const step = event.shiftKey ? 10 : 1;
    if (arrow) onChange(box.id, moveWithin(box, arrow.x * step, arrow.y * step, size), event.repeat);
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove(box.id);
    else return;
    event.preventDefault();
  };

  const onHandleKey = (event: ReactKeyboardEvent, box: Box, corner: number) => {
    const arrow = ARROWS[event.key];
    if (!arrow || belongsToBrowser(event)) return;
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
    <div
      ref={layer} className={css.layer}
      onPointerDown={(event) => event.target === event.currentTarget && press(event)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {boxes.map((box) => (
        <div
          key={box.id}
          className={css.box}
          data-box={box.id}
          data-selected={box.id === selected || undefined}
          // See-through for as long as it is moved, to show what it covers.
          data-moving={box.id === preview?.id || undefined}
          style={place(box.id === preview?.id ? preview.rect : box)}
          tabIndex={0}
          // Only here a screen reader leaves the arrow keys to the page, and does not read the next letter with them.
          role="application"
          aria-label={t.box}
          aria-describedby={`${keysId}-box`}
          onFocus={(event) => event.target === event.currentTarget && onSelect(box.id)}
          onClick={() => onSelect(box.id)}
          // A finger on a box that is not selected scrolls the page. A tap selects the box, or sets the corner that is awaited.
          onPointerDown={(event) => (event.pointerType !== 'touch' || box.id === selected || waiting !== null) && press(event, box)}
          onKeyDown={(event) => onBoxKey(event, box)}
        >
          {box.id === selected && corners(box).map((_, corner) => (
            <button
              key={corner}
              type="button"
              className={css.handle}
              data-corner={corner}
              aria-label={t.corners[corner]}
              aria-describedby={`${keysId}-corner`}
              title={t.corners[corner]}
              onPointerDown={(event) => press(event, box, corner)}
              onKeyDown={(event) => onHandleKey(event, box, corner)}
            />
          ))}
        </div>
      ))}
      {preview && !preview.id && <div className={css.draft} style={place(preview.rect)} />}
    </div>
  );
}
