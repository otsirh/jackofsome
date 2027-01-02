import { belongsToBrowser, broughtDown, useExactLetters, useLang, useMessages, useOnePointer } from '@jackofsome/kit';
import { useRef, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { MARK_GRID, MARK_PATHS, MARK_STROKE } from '../engine/text.ts';
import type { Item } from '../engine/types.ts';
import { documentFontFamily, textBlock } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { placeOf } from './FormField.tsx';
import { Icon } from './Icon.tsx';
import { dragCorner, growsLeft, type Size } from './place.ts';
import { lowerInFile } from './quirks.ts';

interface Props {
  item: Item;
  /** The same item as the pointer has it by now, for as long as it is in the hand. Nothing of that counts before it is let go. */
  held: Item | null;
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
  onHold: (held: Item | null) => void;
  /** `live` is for an arrow key that is held down: all of its steps undo as a single change. Returns whether there is one to undo. */
  onChange: (item: Item, live: boolean) => boolean;
  onResize: (larger: boolean) => void;
  /** From here on it goes along with the pointer, until the next press puts it down. */
  onMove: (event: MouseEvent) => void;
  onRemove: () => void;
  onEdit: () => void;
}

interface Drag {
  /** Where the press was: in the window, and on the item, in points. */
  x: number;
  y: number;
  grip: { x: number; y: number };
  resize: boolean;
  /** What has come of it so far. */
  now?: Item;
}

const DRAG_THRESHOLD = 3;

export function PlacedItem({
  item: kept, held, describedBy, page, scale, selected, away, locate, onSelect, onHold, onChange, onResize, onMove, onRemove, onEdit,
}: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const exact = useExactLetters();
  /** What is seen of it. */
  const item = held ?? kept;
  const element = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** Whether the arrow key that is held down has made its step to undo. The rest of it goes into the same one. */
  const stepped = useRef(false);

  const follow = (event: PointerEvent) => {
    const { x, grip, resize } = drag.current!;
    const to = locate(event);
    const now = resize && kept.kind === 'image'
      ? dragCorner(kept, (event.clientX - x) / scale, page)
      : { ...kept, page: to.page, x: to.x - grip.x, y: to.y - grip.y };
    drag.current!.now = now;
    onHold(now);
  };
  const letGo = () => {
    drag.current = null;
    onHold(null);
  };
  const press = useOnePointer<[resize: boolean]>({
    begin: ({ clientX: x, clientY: y }, resize) => {
      const layer = element.current!.parentElement!.getBoundingClientRect();
      drag.current = { x, y, grip: { x: (x - layer.left) / scale - kept.x, y: (y - layer.top) / scale - kept.y }, resize };
      onHold(kept);
    },
    move: (event) => {
      const { x, y, now } = drag.current!;
      if (now || Math.hypot(event.clientX - x, event.clientY - y) >= DRAG_THRESHOLD) follow(event);
    },
    end: (event) => {
      // The page can have been scrolled under a pointer that stood still. If it was let go out of sight, this is not where.
      if (drag.current!.now && event.type === 'pointerup') follow(event);
      const { now, resize } = drag.current!;
      letGo();
      if (!now && !resize && kept.kind === 'text') return onEdit();
      onSelect();
      if (now) onChange(now, false);
    },
    drop: letGo,
  }, { zooms: true });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || belongsToBrowser(event)) return;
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

  const inUse = selected || held !== null;
  const fromRight = item.kind === 'text' && growsLeft(item);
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
    const { lines, width, height } = textBlock(item, page, lang);
    style.width = width * scale;
    style.height = height * scale;
    const letters = exact(item.size * scale);
    const { fontSize, larger } = letters;
    const fontFamily = documentFontFamily(item.text, lang);
    body = (
      <span
        className={css.itemText} translate="no"
        style={{ top: lowerInFile(item.size * scale, letters, fontFamily), width: `${100 * larger}%`, fontSize, fontFamily, ...broughtDown(larger) }}
      >
        {lines.join('\n')}
      </span>
    );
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
    const turned = item.turn && placeOf({ rect: { ...item, x: 0, y: 0 }, turn: item.turn }, scale);
    body = <img src={item.src} alt="" draggable={false} style={turned ? { position: 'absolute', ...turned } : undefined} />;
  }

  return (
    <div
      ref={element}
      className={css.item}
      data-selected={(inUse && !away) || undefined}
      data-item={item.id}
      data-from-right={fromRight || undefined}
      style={style}
      tabIndex={0}
      // Only here a screen reader leaves the arrow keys to the page, and does not read the next letter with them.
      role="application"
      aria-label={label}
      aria-describedby={describedBy}
      onFocus={(event) => event.target === event.currentTarget && onSelect()}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => press(event, false)}
      onClick={(event) => event.stopPropagation()}
    >
      {body}
      {inUse && (
        <ItemTools
          above={item.y * scale} beside={(fromRight ? item.right! : page.width - item.x) * scale} onResize={onResize} onMove={onMove} onRemove={onRemove}
        />
      )}
      {inUse && item.kind === 'image' && (
        <span className={css.handle} title={t.resize} onPointerDown={(event) => press(event, true)} />
      )}
    </div>
  );
}

export function ItemTools({ above, beside, onResize, onMove, onRemove }: {
  /** How much of the page there is above the item, in pixels, and how much from the left side of the item to the right edge. */
  above: number;
  beside: number;
  onResize: (larger: boolean) => void;
  /** Not for a text that is still being typed. */
  onMove?: (event: MouseEvent) => void;
  onRemove: () => void;
}) {
  const t = useMessages(messages);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return (
    <div
      className={css.itemTools}
      // They stand above the item, or below it where they have no room there.
      data-below={above < 2.5 * rem + 16 || undefined}
      style={{ '--beside': `${beside}px` } as CSSProperties}
      // Keep the press from starting a drag, or from taking focus out of text being typed.
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => event.stopPropagation()}
    >
      <button type="button" aria-label={t.smaller} title={t.smaller} onClick={() => onResize(false)}><Icon name="minus" /></button>
      <button type="button" aria-label={t.larger} title={t.larger} onClick={() => onResize(true)}><Icon name="plus" /></button>
      {onMove && <button type="button" data-once aria-label={t.move} title={t.move} onClick={onMove}><Icon name="move" /></button>}
      <button type="button" aria-label={t.remove} title={t.remove} onClick={onRemove}><Icon name="remove" /></button>
    </div>
  );
}
