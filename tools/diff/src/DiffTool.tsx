import { TextPane, useMessages, useSettled, type ToolProps } from '@jackofsome/kit';
import { useDeferredValue, useMemo, useState } from 'react';
import { compare, fold, type Line, type Row, type Section } from './compare.ts';
import css from './diff.module.css';
import { messages } from './messages.ts';
import { olderFirst } from './order.ts';

const NARROW = '(max-width: 760px)';

export default function DiffTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  /** The two boxes, in the order they stand in. Swapping moves the boxes, so that a file on its way to one of them goes along. */
  const [boxes, setBoxes] = useState(() => boxesFor(initialFiles));
  const { text: left } = boxes[0]!;
  const { text: right } = boxes[1]!;
  /** Two files that come together are the two versions, as long as there is room for both. */
  const onPair = left === '' && right === '' ? (files: File[]) => setBoxes(boxesFor(files)) : undefined;
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [ignoreSpaces, setIgnoreSpaces] = useState(false);
  const [split, setSplit] = useState(() => !window.matchMedia(NARROW).matches);

  // Typing stays smooth: the comparison follows once the text settles.
  const input = useSettled(useMemo(() => ({ left, right }), [left, right]), 200);
  const ready = input.left !== '' && input.right !== '';
  const result = useMemo(
    () => (ready ? compare(input.left, input.right, { ignoreCase, ignoreSpaces }) : null),
    [ready, input, ignoreCase, ignoreSpaces],
  );
  const sections = useDeferredValue(useMemo(() => (result ? fold(result.rows) : []), [result]));
  const differs = result && result.added + result.removed + result.changed > 0;

  let status = t.empty;
  if (ready) {
    if (!result) status = t.tooDifferent;
    else if (differs) status = t.summary(result.changed, result.added, result.removed);
    else status = input.left === input.right ? t.identical : t.equivalent;
  }

  return (
    <main className={css.tool}>
      {/* Texts that differ only in line ends are not called the same. */}
      <div className={css.inputs}>
        {boxes.map(({ id, file, text }, index) => (
          <TextPane
            key={id} label={index === 0 ? t.left : t.right} placeholder={t.placeholder} value={text} file={file} keepLineEnds onPair={onPair}
            onChange={(text) => setBoxes((boxes) => boxes.map((box) => (box.id === id ? { ...box, text } : box)))}
          />
        ))}
      </div>

      <div className={css.controls}>
        <button type="button" className="btn" onClick={() => setBoxes(([one, other]) => [other!, one!])}>{t.swap}</button>
        <label><input type="checkbox" checked={ignoreSpaces} onChange={(event) => setIgnoreSpaces(event.target.checked)} />{t.ignoreSpaces}</label>
        <label><input type="checkbox" checked={ignoreCase} onChange={(event) => setIgnoreCase(event.target.checked)} />{t.ignoreCase}</label>
        <div className={css.views}>
          <button type="button" className="btn" aria-pressed={split} onClick={() => setSplit(true)}>{t.split}</button>
          <button type="button" className="btn" aria-pressed={!split} onClick={() => setSplit(false)}>{t.unified}</button>
        </div>
      </div>

      <p className={css.status} role="status">{status}</p>
      {differs && (
        <div className={css.scroller}>
          <table className={split ? css.split : css.unified}>
            <colgroup>
              <col className={css.numberColumn} /><col />
              <col className={css.numberColumn} />{split && <col />}
            </colgroup>
            {sections.map((section) => {
              const first = section.rows[0]!;
              const key = `${section.kind}:${first.left?.number ?? ''}:${first.right?.number ?? ''}`;
              return <SectionRows key={key} section={section} split={split} />;
            })}
          </table>
        </div>
      )}
    </main>
  );
}

function boxesFor(files: File[]) {
  const [older, newer] = olderFirst(files);
  return [{ id: 'one', file: older, text: '' }, { id: 'other', file: newer, text: '' }];
}

/** Rows added to the page at a time, so huge differences do not freeze it. */
const PAGE = 1000;

function SectionRows({ section, split }: { section: Section; split: boolean }) {
  const t = useMessages(messages);
  const [shown, setShown] = useState(section.kind === 'folded' ? 0 : PAGE);
  const hidden = section.rows.length - shown;
  return (
    <tbody>
      {section.rows.slice(0, shown).map((row) => (split ? <SplitRow key={rowKey(row)} row={row} /> : <UnifiedRow key={rowKey(row)} row={row} />))}
      {hidden > 0 && (
        <tr>
          <td colSpan={split ? 4 : 3} className={css.fold}>
            <button type="button" onClick={() => setShown(shown + PAGE)}>{shown === 0 ? t.folded(hidden) : t.more(hidden)}</button>
          </td>
        </tr>
      )}
    </tbody>
  );
}

const rowKey = (row: Row) => `${row.left?.number ?? ''}:${row.right?.number ?? ''}`;

function SplitRow({ row }: { row: Row }) {
  const changed = row.kind !== 'same';
  return (
    <tr>
      <LineNumber line={row.left} />
      <Code line={row.left} side={changed ? 'removed' : null} />
      <LineNumber line={row.right} />
      <Code line={row.right} side={changed ? 'added' : null} />
    </tr>
  );
}

function UnifiedRow({ row }: { row: Row }) {
  if (row.kind === 'same') {
    return <tr><LineNumber line={row.left} /><LineNumber line={row.right} /><Code line={row.right} side={null} /></tr>;
  }
  return (
    <>
      {row.left && <tr><LineNumber line={row.left} /><LineNumber line={null} /><Code line={row.left} side="removed" /></tr>}
      {row.right && <tr><LineNumber line={null} /><LineNumber line={row.right} /><Code line={row.right} side="added" /></tr>}
    </>
  );
}

function LineNumber({ line }: { line: Line | null }) {
  return <td className={css.number}>{line?.number}</td>;
}

function Code({ line, side }: { line: Line | null; side: 'added' | 'removed' | null }) {
  const t = useMessages(messages);
  if (!line) return <td className={css.none} />;
  const Mark = side === 'removed' ? 'del' : 'ins';
  return (
    <td className={side ? css[side] : undefined}>
      {/* The sign carries the meaning for anyone who cannot tell the colours apart. */}
      <span className={css.sign} role={side ? 'img' : undefined} aria-label={side ? t.kinds[side] : undefined}>
        {side === 'removed' ? '−' : side === 'added' ? '+' : ''}
      </span>
      {line.parts.map((part, index) => (part.changed ? <Mark key={index}>{part.text}</Mark> : part.text))}
    </td>
  );
}
