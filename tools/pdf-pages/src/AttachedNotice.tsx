import { useMessages, useNames } from '@jackofsome/kit';
import { useId, useState } from 'react';
import { messages } from './messages.ts';
import css from './pdf-pages.module.css';
import type { Source } from './sources.ts';

interface Props {
  /** The files that still have a page here. */
  sources: Source[];
  /** Those whose attached files go into the new file. */
  taken: ReadonlySet<string>;
  onChange: (taken: ReadonlySet<string>) => void;
  /** While the file is made it is too late to choose. */
  off: boolean;
  /** Brings a notice into view the first time that something is said of these files. */
  showOnce: (...sources: string[]) => (notice: HTMLElement | null) => void;
}

/**
 * Names the files that are attached to a PDF and that no page shows, such as the data of an electronic invoice, and lets
 * the person take them along. Whoever has done so was not asked about a PDF that is added later, so that one gets a
 * notice of its own.
 */
export function AttachedNotice({ sources, taken, onChange, off, showOnce }: Props) {
  const t = useMessages(messages);
  const list = useNames();
  const id = useId();
  /** A file of the box that was pressed last. Wherever that file goes, the box stays the same one, and keeps the focus. */
  const [pressed, setPressed] = useState('');
  const carrying = sources.flatMap((source) => (source.kind === 'pdf' && source.attached.length > 0 ? [source] : []));
  const groups = [false, true].map((isTaken) => carrying.filter((source) => taken.has(source.id) === isTaken)).filter((group) => group.length > 0);

  return groups.map((group) => {
    const ids = group.map((source) => source.id);
    const key = ids.includes(pressed) ? pressed : ids[0]!;
    // The signs around a name keep it in one piece in a text that runs the other way.
    const names = group.flatMap(({ attached }) => attached.map((name) => `\u2068${name}\u2069`));
    const toggle = (isTaken: boolean) => {
      setPressed(key);
      onChange(new Set([...[...taken].filter((other) => !ids.includes(other)), ...(isTaken ? ids : [])]));
    };
    return (
      <div key={key} className={`notice ${css.attached}`} ref={showOnce(...ids)}>
        <p id={id + key} role="status">{t.attached(list(names), names.length)}</p>
        <label>
          <input type="checkbox" checked={taken.has(key)} disabled={off} aria-describedby={id + key} onChange={(event) => toggle(event.target.checked)} />
          {t.include}
        </label>
      </div>
    );
  });
}
