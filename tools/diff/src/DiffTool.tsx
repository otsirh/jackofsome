import { broughtByKeyboard, pieces, TextPane, useMessages, usePrinting, useSettled, type ToolProps } from '@jackofsome/kit';
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { compare, fold, type Line, type Row, type Section } from './compare.ts';
import css from './diff.module.css';
import { messages } from './messages.ts';
import { olderFirst } from './order.ts';
import { MOST, roomOnPaper } from './paper.ts';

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
  const printing = usePrinting();
  const room = useMemo(() => roomOnPaper(sections, printing ? MOST : 0), [sections, printing]);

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
            onChange={(text, from) => setBoxes((boxes) => boxes.map((box) => (box.id === id ? { ...box, text, from } : box)))}
          />
        ))}
      </div>

      {boxes.map(({ id, from }, index) => from && (
        <p key={id} className="print-only"><strong>{index === 0 ? t.left : t.right}</strong> <bdi>{from.name}</bdi></p>
      ))}
      <div className={css.controls}>
        <button type="button" className="btn" data-once onClick={() => setBoxes(([one, other]) => [other!, one!])}>{t.swap}</button>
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
            {sections.map((section, index) => {
              const first = section.rows[0]!;
              const key = `${section.kind}:${first.left?.number ?? ''}:${first.right?.number ?? ''}`;
              return <SectionRows key={key} section={section} split={split} room={room[index]!} />;
            })}
          </table>
        </div>
      )}
    </main>
  );
}

/** `file` is the one to start with. `from` is the one that the text was read from, until somebody changes it: paper names it. */
function boxesFor(files: File[]): { id: string; file?: File; text: string; from?: File }[] {
  const [older, newer] = olderFirst(files);
  return [{ id: 'one', file: older, text: '' }, { id: 'other', file: newer, text: '' }];
}

/** Rows added to the page at a time, so huge differences do not freeze it. */
const PAGE = 1000;

/** `room` is how many of the rows may go on paper while the page is printed. What is folded stays folded there. */
function SectionRows({ section, split, room }: { section: Section; split: boolean; room: number }) {
  const t = useMessages(messages);
  const [shown, setShown] = useState(section.kind === 'folded' ? 0 : PAGE);
  const drawn = shown === 0 ? 0 : Math.max(shown, room);
  const hidden = section.rows.length - drawn;
  const lines = useRef<HTMLTableSectionElement>(null);
  return (
    <tbody ref={lines} tabIndex={-1}>
      {section.rows.slice(0, drawn).map((row) => (split ? <SplitRow key={rowKey(row)} row={row} /> : <UnifiedRow key={rowKey(row)} row={row} />))}
      {hidden > 0 && (
        <tr>
          <td colSpan={split ? 4 : 3} className={css.fold}>
            <button
              type="button"
              onClick={({ currentTarget }) => {
                // With the last lines the button goes away, and the keyboard goes on where they begin.
                if (hidden <= PAGE && broughtByKeyboard(currentTarget)) lines.current!.focus({ preventScroll: true });
                setShown(shown + PAGE);
              }}
            >
              {shown === 0 ? t.folded(hidden) : t.more(hidden)}
            </button>
            <span className="print-only">{shown === 0 ? t.unchanged(hidden) : t.missing(hidden)}</span>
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
      <span className={css.line} dir="auto">
        {line.parts.map((part, index) => (part.changed ? <Mark key={index}>{pieces(part.text)}</Mark> : pieces(part.text)))}
      </span>
    </td>
  );
}
