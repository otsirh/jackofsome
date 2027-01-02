import { Button, isFromRight, Sentence, setApart, useMessages } from '@jackofsome/kit';
import type { PointerEvent } from 'react';
import type { Page } from './engine/pages.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-pages.module.css';
import type { Source } from './sources.ts';
import { Thumbnail } from './Thumbnail.tsx';

interface Props {
  page: Page;
  source: Source;
  number: number;
  last: boolean;
  selected: boolean;
  dragged: boolean;
  /** The dragged pages would land on this side. */
  drop: 'before' | 'after' | undefined;
  onPointerDown: (event: PointerEvent) => void;
  onSelect: (range: boolean) => void;
  onRotate: () => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
}

export function Tile({ page, source, number, last, selected, dragged, drop, onPointerDown, onSelect, onRotate, onRemove, onMove }: Props) {
  const t = useMessages(messages);
  const originOf = (name: string) => (source.pageCount > 1 ? t.from(name, page.index + 1) : name);
  const origin = originOf(source.name);
  const action = (label: string) => ({ type: 'button' as const, title: `${label}: ${t.page(number)}`, 'aria-label': `${label}: ${t.page(number)}` });
  return (
    <li className={css.tile} data-number={number} data-selected={selected || undefined} data-dragged={dragged || undefined} data-drop={drop}>
      <button
        type="button" className={css.sheet} data-once aria-pressed={selected} aria-label={`${t.page(number)}. ${origin}`}
        onPointerDown={onPointerDown} onClick={(event) => onSelect(event.shiftKey)}
        // Holding a finger would open the browser's menu for the picture.
        onContextMenu={(event) => event.preventDefault()}
      >
        <Thumbnail source={source} index={page.index} turn={page.turn} />
        {selected && <span className={css.check}><Icon name="check" /></span>}
      </button>
      <p className={css.caption}>
        <strong>{`${number} `}</strong>
        {/* It goes by the name. Of one that is too long, the beginning is to be read. */}
        <span title={origin} dir={isFromRight(source.name) ? 'rtl' : 'ltr'}><Sentence>{originOf(setApart(source.name))}</Sentence></span>
      </p>
      <div className={css.actions}>
        <Button {...action(t.earlier)} off={number === 1} onClick={() => onMove(-1)}><Icon name="earlier" /></Button>
        <button {...action(t.rotate)} onClick={onRotate}><Icon name="rotate" /></button>
        <button {...action(t.remove)} onClick={onRemove}><Icon name="remove" /></button>
        <Button {...action(t.later)} off={last} onClick={() => onMove(1)}><Icon name="later" /></Button>
      </div>
    </li>
  );
}
