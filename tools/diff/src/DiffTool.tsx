import {
  awaiting, broughtByKeyboard, composed, direction, emptyBox, hasUnsavedText, keep, lookOf, pieces, Sentence, setApart, TextPane, useLang,
  useMessages, useNameOf, usePrinting, useSettled, type TextBox, type ToolProps,
} from '@jackofsome/kit';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { compare, fold, type Line, type Odd, type Part, type Row, type Section } from './compare.ts';
import css from './diff.module.css';
import { otherEnds, versionsOf } from './files.ts';
import { messages } from './messages.ts';
import { olderFirst } from './order.ts';
import { MOST, roomOnPaper } from './paper.ts';
import { places } from './places.ts';

export { messages };

const NARROW = '(max-width: 47.5em)';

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
  const [older, newer] = [sides[0]!.box, sides[1]!.box];
  const input = useSettled(useMemo(() => versionsOf(older, newer), [left, older.from, older.edited, right, newer.from, newer.edited]), 200);
  const ready = input.left !== '' && input.right !== '';
  const result = useMemo(
    () => (ready ? compare(input.left, input.right, { ignoreCase, ignoreSpaces }) : null),
    [ready, input, ignoreCase, ignoreSpaces],
  );
  const sections = useDeferredValue(useMemo(() => (result ? fold(result.rows) : []), [result]));
  const differs = result && result.added + result.removed + result.changed > 0;
  const ends = useMemo(() => (differs && input.areFiles ? otherEnds(input.left, input.right, result.rows) : []), [differs, input, result]);
  /** The longer of the two texts has the longest number for a line. */
  const last = Math.max(...(['left', 'right'] as const).map((side) => result?.rows.findLast((row) => row[side])?.[side]!.number ?? 0));
  const printing = usePrinting();
  const room = useMemo(() => roomOnPaper(sections, printing ? MOST : 0), [sections, printing]);

  let status = t.empty;
  if (ready) {
    if (!result) status = t.tooDifferent;
    else if (differs) status = t.summary(result.changed, result.added, result.removed);
    else if (result.inPieces) status = t.none;
    else if (input.left !== input.right) status = t.equivalent;
    else status = input.filesDiffer ? t.filesDiffer : t.identical;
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
        <p key={id} className="print-only"><strong>{`${index === 0 ? t.left : t.right} `}</strong><bdi translate="no">{from.name}</bdi></p>
      ))}
      <div className={css.controls}>
        <button type="button" className="btn" data-once onClick={() => setSides(([one, other]) => [other!, one!])}>{t.swap}</button>
        <label><input type="checkbox" checked={ignoreSpaces} onChange={(event) => choose({ ignoreSpaces: event.target.checked })} /><span>{t.ignoreSpaces}</span></label>
        <label><input type="checkbox" checked={ignoreCase} onChange={(event) => choose({ ignoreCase: event.target.checked })} /><span>{t.ignoreCase}</span></label>
        <div className={css.views}>
          <button type="button" className="btn" aria-pressed={split} onClick={() => choose({ split: true })}>{t.split}</button>
          <button type="button" className="btn" aria-pressed={!split} onClick={() => choose({ split: false })}>{t.unified}</button>
        </div>
      </div>

      <div className={css.status}>
        <div role="status">
          <p>{status}</p>
          {result?.inPieces && <p><Sentence>{t.inPieces(setApart(result.inPieces.letter), places(result.inPieces.lines))}</Sentence></p>}
          {result?.inPieces && !differs && composed(input.left) !== composed(input.right) && <p>{t.besides}</p>}
        </div>
        {/* What nobody finds in the lines. The status is read out as a whole whenever a letter changes it, and this stays as it is. */}
        <div aria-live="polite">
          {ends.length > 0 && <p><Sentence>{t.lineEnds(places(ends))}</Sentence></p>}
          {ready && input.marked && <p>{t.mark(input.marked === 'right')}</p>}
          {ready && input.encodings && <p><Sentence>{t.encodings(setApart(input.encodings[0]), setApart(input.encodings[1]))}</Sentence></p>}
        </div>
      </div>
      {differs && (
        <div className={css.scroller}>
          <table className={split ? css.split : css.unified} style={{ '--digits': String(last).length } as CSSProperties}>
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

/**
 * Two files are the two versions. A single one goes to the side that is still empty, or else to the first. If another file is
 * on its way there, that one gives way only if the other side is not empty.
 */
function given(sides: Side[], files: File[]): Side[] {
  const [older, newer] = olderFirst(files);
  const empty = sides.filter(({ box }) => box.text === '');
  const free = empty.find(({ box }) => !box.awaited) ?? empty[0] ?? sides[0]!;
  return sides.map(({ id, box }, index) => {
    const file = newer ? [older, newer][index] : id === free.id ? older : undefined;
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
        <span translate="no">
          {line.parts.map((part, index) => (
            part.changed ? (
              <Mark key={index} className={part.odd ? frame(part.text) : undefined} data-blank={isBlank(part) || undefined}>{pieces(part.text)}</Mark>
            ) : pieces(part.text)
          ))}
        </span>
        {line.odd && <Names odd={line.odd} />}
      </span>
    </td>
  );
}

/** Around what has a name below the line. What has no width gets some, or there would be nothing to see. */
const frame = (text: string) => (lookOf(text) === '' ? css.unseen : css.odd);
/** Whether nothing is seen of it but its mark. */
const isBlank = ({ text, odd }: Part) => (odd ? lookOf(text) : text).trim() === '';

/** The most odd characters of a line that are named. A line of them alone would have more names than text. */
const MOST_NAMES = 12;

/** What the odd characters of a line are. Below it nobody takes that for a part of the text, and nobody needs a mouse to get at it. */
function Names({ odd }: { odd: Odd[] }) {
  const lang = useLang();
  const nameOf = useNameOf();
  const named = new Map<string, string[]>();
  for (const { character, kind } of odd.slice(0, MOST_NAMES)) {
    const name = nameOf(character, kind);
    named.set(name, [...(named.get(name) ?? []), character]);
  }
  /** Of what cannot be seen the frame is enough, and some of it would break the row. */
  const shown = (character: string) => (lookOf(character) === '' ? '' : character);
  return (
    <span className={css.names} role="note" dir={direction(lang)}>
      {Array.from(named, ([name, characters]) => (
        <span key={name}>
          {characters.map((character) => (
            <span key={character} aria-hidden={shown(character).trim() === ''} translate="no"><bdi className={frame(character)}>{shown(character)}</bdi> </span>
          ))}
          <Sentence>{`${name} `}</Sentence>
        </span>
      ))}
      {odd.length > MOST_NAMES && <span>…</span>}
    </span>
  );
}
