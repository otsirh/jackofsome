import { useMessages, usePrinting } from '@jackofsome/kit';
import { useEffect, useState } from 'react';
import { inOrder, TURNS, withCodes } from './inOrder.tsx';
import css from './json.module.css';
import { messages } from './messages.ts';
import { beginning } from './beginning.ts';
import { nameOf, shortNameOf } from './names.ts';
import { isOpenAtFirst, MOST, noteOpen, shareOut } from './paper.ts';
import { JsonGroup, type JsonNode } from './parse.ts';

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

/**
 * So much of a value or a key is shown in its row. A photo or a document can be in there as text, and all of it would hold the
 * page for minutes. In a large text there may be a hundred of them beside each other.
 */
const MOST_IN_ROW = 250_000;
const MOST_IN_ROW_OF_MANY = 10_000;
/** A text is large from here on. */
const LARGE = 3_000_000;

export function Tree(props: Props) {
  const printing = usePrinting();
  const { node } = props;
  const isLarge = node instanceof JsonGroup && node.source.text.length > LARGE;
  return <Branch {...props} room={printing ? MOST : 0} most={isLarge ? MOST_IN_ROW_OF_MANY : MOST_IN_ROW} />;
}

/** `room` is how many rows it may take on paper while the page is printed, with all that is in it, and `most` how long the text in a row may be. */
function Branch({ node, name, depth, selected, onSelect, room, most }: Props & { room: number; most: number }) {
  const t = useMessages(messages);
  const [open, setOpen] = useState(isOpenAtFirst(depth));
  useEffect(() => noteOpen(node, open), [node, open]);
  const [shown, setShown] = useState(PAGE);
  const shares = shareOut(node, depth, room);
  const drawn = Math.max(shown, shares.length);
  const group = node instanceof JsonGroup ? node : null;
  const count = group?.count ?? 0;
  // Only those on the page: an array can have a million items, and every click in the tree comes through here.
  const children = open && group ? group.first(drawn) : [];
  const inRow = (text: string) => (text.length > most ? `${beginning(text, most)}…` : text);

  return (
    <li>
      <div className={css.row} data-selected={selected === node || undefined}>
        {count > 0 && (
          <button type="button" className={css.toggle} data-once aria-expanded={open} aria-label={`${open ? t.collapse : t.expand} ${typeof name === 'string' ? shortNameOf(name) : name ?? t.root}`} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          </button>
        )}
        <button type="button" className={css.entry} onClick={() => onSelect([])}>
          {typeof name === 'number' ? <span className={css.index} translate="no">{`${name}: `}</span> : name !== undefined && keyBefore(nameOf(inRow(name)))}
          {node instanceof JsonGroup
            ? size(node.kind === 'object' ? '{ } ' : '[ ] ', count > 0 ? t.count[node.kind](count) : '')
            : <span className={css[node.kind]} translate="no">{node.kind === 'string' ? withCodes(`"${inRow(node.value)}"`) : inRow(node.raw)}</span>}
        </button>
      </div>
      {children.length > 0 && (
        <ul>
          {children.map(({ name, value }, index) => (
            // Keys can repeat, so the position is the identity.
            <Branch
              key={index} node={value} name={name} depth={depth + 1} selected={selected} onSelect={(way) => onSelect([index, ...way])}
              room={shares[index] ?? 0} most={most}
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
