import { takeHold, useLang, useMessages } from '@jackofsome/kit';
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { MARK_GRID, MARK_PATHS, MARK_STROKE } from '../engine/text.ts';
import type { Item } from '../engine/types.ts';
import { documentFontFamily } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { Icon } from './Icon.tsx';
import { dragCorner, type Size } from './place.ts';

interface Props {
  item: Item;
  /** The id of the text on what can be done with it. */
  describedBy: string;
  /** The size of the page, in points. */
  page: Size;
  scale: number;
  selected: boolean;
  /**
   * Dragged over another page, the item is drawn there. This element stays, unseen, because the pointer
   * holds the item by it.
   */
  away: boolean;
  /** The page under the pointer, and the place on it in points. */
  locate: (event: PointerEvent) => { page: number; x: number; y: number };
  onSelect: () => void;
  /** When the pointer takes hold of the item, and when it lets go. */
  onHold: (holds: boolean) => void;
  /** `live` marks the follow-up steps of one drag, which undo as a single change. Returns whether there is one to undo. */
  onChange: (item: Item, live: boolean) => boolean;
  onResize: (larger: boolean) => void;
  onRemove: () => void;
  onEdit: () => void;
}

interface Drag {
  pointer: number;
  /** Where the press was: in the window, and on the item, in points. */
  x: number;
  y: number;
  grip: { x: number; y: number };
  from: Item;
  moved: boolean;
  resize: boolean;
}

const DRAG_THRESHOLD = 3;

export function PlacedItem({ item, describedBy, page, scale, selected, away, locate, onSelect, onHold, onChange, onResize, onRemove, onEdit }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const drag = useRef<Drag | null>(null);
  /** Whether this drag, or the arrow key held down, has made its step to undo. The rest of it goes into the same one. */
  const stepped = useRef(false);

  /** The drag that this pointer makes. Another finger on the item makes none, and does not end one. */
  const dragOf = (event: PointerEvent) => (drag.current?.pointer === event.pointerId ? drag.current : null);

  const start = (event: PointerEvent, resize: boolean) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    takeHold();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    const grip = { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, grip, from: item, moved: false, resize };
    stepped.current = false;
    onSelect();
    onHold(true);
  };
  const follow = (current: Drag, event: PointerEvent) => {
    const dx = event.clientX - current.x;
    if (!current.moved && Math.hypot(dx, event.clientY - current.y) < DRAG_THRESHOLD) return;
    current.moved = true;
    const { from, grip } = current;
    const to = locate(event);
    const next = current.resize && from.kind === 'image'
      ? dragCorner(from, dx / scale, page)
      : { ...from, page: to.page, x: to.x - grip.x, y: to.y - grip.y };
    stepped.current = onChange(next, stepped.current);
  };
  const move = (event: PointerEvent) => {
    const current = dragOf(event);
    if (!current) return;
    if (event.pointerType !== 'mouse' || event.buttons & 1) return follow(current, event);
    // The button was let go where the page could not see it, over another window for one.
    // Firefox would still send the next click here, wherever it is made.
    (event.target as Element).releasePointerCapture(event.pointerId);
    letGo();
  };
  const end = (event: PointerEvent) => {
    const current = dragOf(event);
    if (!current) return;
    // The page can have been scrolled under a pointer that stood still.
    if (current.moved) follow(current, event);
    letGo();
    if (!current.moved && !current.resize && item.kind === 'text') onEdit();
  };
  const letGo = () => {
    drag.current = null;
    onHold(false);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, Item> = {
      ArrowLeft: { ...item, x: item.x - step },
      ArrowRight: { ...item, x: item.x + step },
      ArrowUp: { ...item, y: item.y - step },
      ArrowDown: { ...item, y: item.y + step },
    };
    const next = moves[event.key];
    if (next) stepped.current = onChange(next, event.repeat && stepped.current);
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove();
    else if (event.key === 'Enter' && item.kind === 'text') onEdit();
    else return;
    event.preventDefault();
  };

  const style: CSSProperties = { left: item.x * scale, top: item.y * scale };
  if (away) {
    style.visibility = 'hidden';
    // Its place is one on the other page. In the layout of this one it could stretch the area that scrolls.
    style.position = 'fixed';
  }
  let label: string;
  let body;
  if (item.kind === 'text') {
    label = item.text;
    style.fontSize = item.size * scale;
    style.fontFamily = documentFontFamily(item.text, lang);
    body = <span className={css.itemText}>{item.text}</span>;
  } else if (item.kind === 'mark') {
    label = t[item.mark];
    style.width = style.height = item.size * scale;
    body = (
      <svg viewBox={`0 0 ${MARK_GRID} ${MARK_GRID}`} fill="none" stroke="#000" strokeWidth={MARK_STROKE} strokeLinecap="round" overflow="visible">
        <path d={MARK_PATHS[item.mark]} />
      </svg>
    );
  } else {
    label = t.signatureItem;
    style.width = item.width * scale;
    style.height = item.height * scale;
    body = <img src={item.src} alt="" draggable={false} />;
  }

  return (
    <div
      className={css.item}
      data-selected={selected || undefined}
      data-item={item.id}
      style={style}
      tabIndex={0}
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      onFocus={(event) => event.target === event.currentTarget && onSelect()}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => start(event, false)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={(event) => dragOf(event) && letGo()}
      onClick={(event) => event.stopPropagation()}
    >
      {body}
      {selected && (
        <ItemTools below={item.y * scale < 56} onResize={onResize} onRemove={onRemove} />
      )}
      {selected && item.kind === 'image' && (
        <span className={css.handle} title={t.resize} onPointerDown={(event) => start(event, true)} />
      )}
    </div>
  );
}

export function ItemTools({ below, onResize, onRemove }: {
  below: boolean;
  onResize: (larger: boolean) => void;
  onRemove: () => void;
}) {
  const t = useMessages(messages);
  return (
    <div
      className={css.itemTools}
      data-below={below || undefined}
      // Keep the press from starting a drag, or from taking focus out of text being typed.
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => event.stopPropagation()}
    >
      <button type="button" aria-label={t.smaller} title={t.smaller} onClick={() => onResize(false)}><Icon name="minus" /></button>
      <button type="button" aria-label={t.larger} title={t.larger} onClick={() => onResize(true)}><Icon name="plus" /></button>
      <button type="button" aria-label={t.remove} title={t.remove} onClick={onRemove}><Icon name="remove" /></button>
    </div>
  );
}
