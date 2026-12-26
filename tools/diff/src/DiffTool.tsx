import {
  awaiting, broughtByKeyboard, emptyBox, hasUnsavedText, keep, pieces, TextPane, useMessages, usePrinting, useSettled, type TextBox, type ToolProps,
} from '@jackofsome/kit';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { compare, fold, type Line, type Row, type Section } from './compare.ts';
import css from './diff.module.css';
import { messages } from './messages.ts';
import { olderFirst } from './order.ts';
import { MOST, roomOnPaper } from './paper.ts';

const NARROW = '(max-width: 760px)';

interface Side {
  id: string;
  box: TextBox;
}

interface Kept {
  /** The two boxes, in the order they stand in. Swapping moves the boxes, so that a file on its way to one of them goes along. */
  sides: Side[];
  ignoreCase: boolean;
  ignoreSpaces: boolean;
  /** As long as nobody has chosen, it goes by how wide the page is. */
  split?: boolean;
}

const useKept = keep<Kept>(
  { sides: [{ id: 'one', box: emptyBox }, { id: 'other', box: emptyBox }], ignoreCase: false, ignoreSpaces: false },
  ({ sides }) => sides.some(({ box }) => hasUnsavedText(box)),
);

export default function DiffTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  const [isWide] = useState(() => !window.matchMedia(NARROW).matches);
  const [{ sides, ignoreCase, ignoreSpaces, split = isWide }, change] = useKept();
  const { text: left } = sides[0]!.box;
  const { text: right } = sides[1]!.box;

  const choose = (options: Partial<Kept>) => change((kept) => ({ ...kept, ...options }));
  const setSides = (step: (sides: Side[]) => Side[]) => change((kept) => ({ ...kept, sides: step(kept.sides) }));
  useEffect(() => {
    if (initialFiles.length > 0) setSides((sides) => given(sides, initialFiles));
  }, [initialFiles]);
  /** Two files that come together are the two versions, as long as there is room for both. */
  const onPair = left === '' && right === '' ? (files: File[]) => setSides((sides) => given(sides, files)) : undefined;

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
        {sides.map(({ id, box }, index) => (
          <TextPane
            key={id} label={index === 0 ? t.left : t.right} placeholder={t.placeholder} box={box} keepLineEnds onPair={onPair}
            onChange={(step) => setSides((sides) => sides.map((side) => (side.id === id ? { id, box: step(side.box) } : side)))}
          />
        ))}
      </div>

      {/* Not once somebody has changed the text: it is not what is in the file any more. */}
      {sides.map(({ id, box: { from, edited } }, index) => from && !edited && (
        <p key={id} className="print-only"><strong>{index === 0 ? t.left : t.right}</strong> <bdi>{from.name}</bdi></p>
      ))}
      <div className={css.controls}>
        <button type="button" className="btn" data-once onClick={() => setSides(([one, other]) => [other!, one!])}>{t.swap}</button>
        <label><input type="checkbox" checked={ignoreSpaces} onChange={(event) => choose({ ignoreSpaces: event.target.checked })} />{t.ignoreSpaces}</label>
        <label><input type="checkbox" checked={ignoreCase} onChange={(event) => choose({ ignoreCase: event.target.checked })} />{t.ignoreCase}</label>
        <div className={css.views}>
          <button type="button" className="btn" aria-pressed={split} onClick={() => choose({ split: true })}>{t.split}</button>
          <button type="button" className="btn" aria-pressed={!split} onClick={() => choose({ split: false })}>{t.unified}</button>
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

/** Two files are the two versions. A single one goes to the side that is still empty, or else to the first. */
function given(sides: Side[], files: File[]): Side[] {
  const [older, newer] = olderFirst(files);
  const free = sides.findIndex(({ box }) => box.text === '');
  return sides.map(({ id, box }, index) => {
    const file = newer ? [older, newer][index] : index === Math.max(free, 0) ? older : undefined;
    return { id, box: file ? awaiting(box, file) : box };
  });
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
