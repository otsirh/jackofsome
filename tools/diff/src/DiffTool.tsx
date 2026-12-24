import { defineMessages, readText, TextPane, useMessages, type ToolProps } from '@handy/kit';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { compare, fold, type Line, type Row, type Section } from './compare.ts';
import css from './diff.module.css';

const messages = defineMessages({
  bg: {
    left: 'Стара версия',
    right: 'Нова версия',
    placeholder: 'Постави текст или пусни файл тук',
    swap: 'Размени ги',
    ignoreCase: 'Без разлика в главни и малки букви',
    ignoreSpaces: 'Без разлика в интервалите',
    split: 'Един до друг',
    unified: 'Един под друг',
    empty: 'Сложи текст и от двете страни, за да видиш разликите.',
    identical: 'Текстовете са напълно еднакви.',
    equivalent: 'Няма разлики за показване. Текстовете се различават само по края на редовете или по нещата, които си избрал да пропуснеш.',
    tooDifferent: 'Текстовете са твърде големи и различни, за да се сравнят тук. Опитай с по-малка част от тях.',
    summary: (changed: number, added: number, removed: number) =>
      [
        changed && `${changed} ${changed === 1 ? 'променен ред' : 'променени реда'}`,
        added && `${added} ${added === 1 ? 'добавен' : 'добавени'}`,
        removed && `${removed} ${removed === 1 ? 'премахнат' : 'премахнати'}`,
      ].filter(Boolean).join(', '),
    folded: (count: number) => `Покажи още ${count} еднакви реда`,
    more: (count: number) => `Покажи още ${count} реда`,
    kinds: { changed: 'Променен', added: 'Добавен', removed: 'Премахнат' },
  },
  en: {
    left: 'Old version',
    right: 'New version',
    placeholder: 'Paste text or drop a file here',
    swap: 'Swap',
    ignoreCase: 'Ignore upper and lower case',
    ignoreSpaces: 'Ignore spaces',
    split: 'Side by side',
    unified: 'One column',
    empty: 'Put text on both sides to see the differences.',
    identical: 'The texts are exactly the same.',
    equivalent: 'No differences to show. The texts differ only in line endings or in what you chose to ignore.',
    tooDifferent: 'The texts are too large and too different to compare here. Try a smaller part of them.',
    summary: (changed: number, added: number, removed: number) =>
      [
        changed && `${changed} ${changed === 1 ? 'line' : 'lines'} changed`,
        added && `${added} added`,
        removed && `${removed} removed`,
      ].filter(Boolean).join(', '),
    folded: (count: number) => `Show ${count} more unchanged lines`,
    more: (count: number) => `Show ${count} more lines`,
    kinds: { changed: 'Changed', added: 'Added', removed: 'Removed' },
  },
});

const NARROW = '(max-width: 760px)';

export default function DiffTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [ignoreSpaces, setIgnoreSpaces] = useState(false);
  const [split, setSplit] = useState(() => !window.matchMedia(NARROW).matches);

  useEffect(() => {
    if (initialFile) readText(initialFile).then(setLeft, console.error);
  }, [initialFile]);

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
      <div className={css.inputs}>
        <TextPane label={t.left} placeholder={t.placeholder} value={left} onChange={setLeft} />
        <TextPane label={t.right} placeholder={t.placeholder} value={right} onChange={setRight} />
      </div>

      <div className={css.controls}>
        <button
          type="button" className="btn"
          onClick={() => {
            setLeft(right);
            setRight(left);
          }}
        >
          {t.swap}
        </button>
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
      <Number line={row.left} />
      <Code line={row.left} side={changed ? 'removed' : null} />
      <Number line={row.right} />
      <Code line={row.right} side={changed ? 'added' : null} />
    </tr>
  );
}

function UnifiedRow({ row }: { row: Row }) {
  if (row.kind === 'same') {
    return <tr><Number line={row.left} /><Number line={row.right} /><Code line={row.right} side={null} /></tr>;
  }
  return (
    <>
      {row.left && <tr><Number line={row.left} /><Number line={null} /><Code line={row.left} side="removed" /></tr>}
      {row.right && <tr><Number line={null} /><Number line={row.right} /><Code line={row.right} side="added" /></tr>}
    </>
  );
}

function Number({ line }: { line: Line | null }) {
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

function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
