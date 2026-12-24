import { useMessages } from '@handy/kit';
import { useState } from 'react';
import css from './json.module.css';
import { messages } from './messages.ts';
import { childPath, type JsonNode } from './parse.ts';

export interface Selection {
  path: string;
  node: JsonNode;
}

interface Props {
  node: JsonNode;
  /** Undefined for the root. */
  name?: string | number;
  path: string;
  depth: number;
  selected: string | null;
  onSelect: (selection: Selection) => void;
}

/** Children added to the page at a time: arrays with thousands of items are common. */
const PAGE = 100;

export function Tree({ node, name, path, depth, selected, onSelect }: Props) {
  const t = useMessages(messages);
  const children: [string | number, JsonNode][] =
    node.kind === 'object' ? node.entries.map((entry) => [entry.key, entry.value])
    : node.kind === 'array' ? node.items.map((item, index) => [index, item])
    : [];
  const [open, setOpen] = useState(depth < 2);
  const [shown, setShown] = useState(PAGE);
  const container = node.kind === 'object' || node.kind === 'array';

  return (
    <li>
      <div className={css.row} data-selected={selected === path || undefined}>
        {children.length > 0 ? (
          <button type="button" className={css.toggle} aria-expanded={open} aria-label={`${open ? t.collapse : t.expand} ${name ?? t.root}`} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          </button>
        ) : <span className={css.toggle} />}
        <button type="button" className={css.entry} onClick={() => onSelect({ path, node })}>
          {name !== undefined && <span className={typeof name === 'number' ? css.index : css.key}>{name === '' ? '""' : name}: </span>}
          {container
            ? <span className={css.count}>{node.kind === 'object' ? '{ }' : '[ ]'} {children.length > 0 && t.count[node.kind](children.length)}</span>
            : <span className={css[node.kind]}>{node.kind === 'string' ? `"${node.value}"` : node.raw}</span>}
        </button>
      </div>
      {open && children.length > 0 && (
        <ul>
          {children.slice(0, shown).map(([key, child], index) => (
            // Keys can repeat, so the position is the identity.
            <Tree key={index} node={child} name={key} path={childPath(path, key)} depth={depth + 1} selected={selected} onSelect={onSelect} />
          ))}
          {children.length > shown && (
            <li><button type="button" className={css.more} onClick={() => setShown(shown + PAGE)}>{t.more(children.length - shown)}</button></li>
          )}
        </ul>
      )}
    </li>
  );
}
