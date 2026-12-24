import { useLang, useMessages } from '@handy/kit';
import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { MARK_GRID, MARK_PATHS, MARK_STROKE } from '../engine/text.ts';
import type { Item } from '../engine/types.ts';
import { documentFontFamily } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { Icon } from './Icon.tsx';

export type ItemChange = Partial<{ x: number; y: number; width: number; height: number; size: number }>;

interface Props {
  item: Item;
  scale: number;
  selected: boolean;
  onSelect: () => void;
  /** `live` marks the follow-up steps of one drag, which undo as a single change. */
  onChange: (change: ItemChange, live: boolean) => void;
  onRemove: () => void;
  onEdit: () => void;
}

const DRAG_THRESHOLD = 3;

export function PlacedItem({ item, scale, selected, onSelect, onChange, onRemove, onEdit }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const drag = useRef<{ x: number; y: number; item: Item; moved: boolean; resize: boolean; wasSelected: boolean } | null>(null);

  const start = (event: PointerEvent, resize: boolean) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, item, moved: false, resize, wasSelected: selected };
    onSelect();
  };
  const move = (event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    const live = current.moved;
    current.moved = true;
    const from = current.item;
    if (!current.resize) onChange({ x: from.x + dx / scale, y: from.y + dy / scale }, live);
    else if (from.kind === 'image') {
      const width = Math.max(16, from.width + dx / scale);
      onChange({ width, height: (from.height * width) / from.width }, live);
    }
  };
  const end = () => {
    const current = drag.current;
    drag.current = null;
    if (current && !current.moved && !current.resize && item.kind === 'text') onEdit();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, ItemChange> = {
      ArrowLeft: { x: item.x - step },
      ArrowRight: { x: item.x + step },
      ArrowUp: { y: item.y - step },
      ArrowDown: { y: item.y + step },
    };
    const change = moves[event.key];
    if (change) onChange(change, event.repeat);
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove();
    else if (event.key === 'Enter' && item.kind === 'text') onEdit();
    else return;
    event.preventDefault();
  };

  const resizeBy = (factor: number) => {
    if (item.kind === 'image') onChange({ width: item.width * factor, height: item.height * factor }, false);
    else onChange({ size: Math.min(96, Math.max(5, Math.round(item.size + (factor > 1 ? 1 : -1)))) }, false);
  };

  const style: CSSProperties = { left: item.x * scale, top: item.y * scale };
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
      data-item
      style={style}
      tabIndex={0}
      role="group"
      aria-label={label}
      onFocus={(event) => event.target === event.currentTarget && onSelect()}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => start(event, false)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={() => (drag.current = null)}
      onClick={(event) => event.stopPropagation()}
    >
      {body}
      {selected && (
        <ItemTools below={item.y * scale < 56} onResize={resizeBy} onRemove={onRemove} />
      )}
      {selected && item.kind === 'image' && (
        <span className={css.handle} title={t.resize} onPointerDown={(event) => start(event, true)} />
      )}
    </div>
  );
}

export function ItemTools({ below, onResize, onRemove }: {
  below: boolean;
  onResize: (factor: number) => void;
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
      <button type="button" aria-label={t.smaller} title={t.smaller} onClick={() => onResize(1 / 1.15)}><Icon name="minus" /></button>
      <button type="button" aria-label={t.larger} title={t.larger} onClick={() => onResize(1.15)}><Icon name="plus" /></button>
      <button type="button" aria-label={t.remove} title={t.remove} onClick={onRemove}><Icon name="remove" /></button>
    </div>
  );
}
