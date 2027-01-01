import { useMessages, usePrinting } from '@jackofsome/kit';
import { useEffect, useState } from 'react';
import { inOrder, TURNS, withCodes } from './inOrder.tsx';
import css from './json.module.css';
import { messages } from './messages.ts';
import { nameOf, shortNameOf } from './names.ts';
import { isOpenAtFirst, MOST, noteOpen, shareOut } from './paper.ts';
import type { JsonNode } from './parse.ts';

interface Props {
  node: JsonNode;
  /** Undefined for the root. */
  name?: string | number;
  depth: number;
  selected?: JsonNode;
  /** Is told which child of `node` was clicked, then which child of that one, and so on. */
  onSelect: (way: number[]) => void;
}

/** Children added to the page at a time: arrays with thousands of items are common. */
const PAGE = 100;

export function Tree(props: Props) {
  const printing = usePrinting();
  return <Branch {...props} room={printing ? MOST : 0} />;
}

/** `room` is how many rows it may take on paper while the page is printed, with all that is in it. */
function Branch({ node, name, depth, selected, onSelect, room }: Props & { room: number }) {
  const t = useMessages(messages);
  const [open, setOpen] = useState(isOpenAtFirst(depth));
  useEffect(() => noteOpen(node, open), [node, open]);
  const [shown, setShown] = useState(PAGE);
  const shares = shareOut(node, depth, room);
  const drawn = Math.max(shown, shares.length);
  const container = node.kind === 'object' || node.kind === 'array';
  const count = node.kind === 'object' ? node.entries.length : node.kind === 'array' ? node.items.length : 0;
  // Only those on the page: an array can have a million items, and every click in the tree comes through here.
  const children: [string | number, JsonNode][] =
    !open ? []
    : node.kind === 'object' ? node.entries.slice(0, drawn).map((entry) => [entry.key, entry.value])
    : node.kind === 'array' ? node.items.slice(0, drawn).map((item, index) => [index, item])
    : [];

  return (
    <li>
      <div className={css.row} data-selected={selected === node || undefined}>
        {count > 0 && (
          <button type="button" className={css.toggle} data-once aria-expanded={open} aria-label={`${open ? t.collapse : t.expand} ${typeof name === 'string' ? shortNameOf(name) : name ?? t.root}`} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          </button>
        )}
        <button type="button" className={css.entry} onClick={() => onSelect([])}>
          {typeof name === 'number' ? <span className={css.index} translate="no">{`${name}: `}</span> : name !== undefined && keyBefore(nameOf(name))}
          {container
            ? size(node.kind === 'object' ? '{ } ' : '[ ] ', count > 0 ? t.count[node.kind](count) : '')
            : <span className={css[node.kind]} translate="no">{node.kind === 'string' ? withCodes(`"${node.value}"`) : node.raw}</span>}
        </button>
      </div>
      {children.length > 0 && (
        <ul>
          {children.map(([key, child], index) => (
            // Keys can repeat, so the position is the identity.
            <Branch
              key={index} node={child} name={key} depth={depth + 1} selected={selected} onSelect={(way) => onSelect([index, ...way])}
              room={shares[index] ?? 0}
            />
          ))}
          {count > drawn && (
            <li>
              <button type="button" className={css.more} onClick={() => setShown(shown + PAGE)}>{t.more(count - drawn)}</button>
              <span className="print-only">{t.missing(count - drawn)}</span>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/*
 * An Arabic word would draw the colon and the number beside it over to its other side, so it has an element of its own there.
 * Only there: in a tree of a hundred thousand rows every element in a row takes its time.
 */

function keyBefore(name: string) {
  if (!TURNS.test(name)) return <span className={css.key} translate="no">{`${name}: `}</span>;
  // One in quotes can have escapes in it.
  return <span className={css.key} translate="no"><bdi>{name.startsWith('"') ? inOrder(name) : name}</bdi>{': '}</span>;
}

function size(brackets: string, count: string) {
  if (!TURNS.test(count)) return <span className={css.count}>{brackets + count}</span>;
  return <><span className={css.count}>{brackets}</span><bdi className={css.count}>{count}</bdi></>;
}
