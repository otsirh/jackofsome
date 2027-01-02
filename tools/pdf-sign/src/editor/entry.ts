import type { useHistory } from '@jackofsome/kit';
import type { FieldValue, FieldValues, Item, Widget } from '../engine/types.ts';

/** What the person has made out of the file: what is placed on its pages, and what is filled into its form. */
export interface Work {
  items: Item[];
  changes: FieldValues;
  /** What a form with scripts has said of its fields. */
  told?: Readonly<Record<string, Told>>;
  /** The places where the last step has entered something, until the form has been asked what comes of it. */
  due?: readonly string[];
  /** The totals that the form could not work out. */
  failed?: readonly string[];
}

/** What a form says of one of its fields. */
export interface Told {
  /** The value that this is about. Once the field has another one, this says nothing any more. */
  value: FieldValue;
  /** How the form writes it. */
  look?: string;
  /** What the person had entered there last. */
  entered?: FieldValue;
  /** The form does not take that. It stays all the same, and counts for nothing. */
  isRefused?: true;
}

/**
 * What somebody is typing into a field. For Undo it is one step from the first letter until the field is left, as nobody
 * wants to take back an address letter by letter. For a slip in the middle of it the browser has an undo of its own.
 */
export interface Entry {
  /** The field, or none if this has begun in a text on the page. */
  widget?: Widget;
  /** The work before the first letter. */
  from: Work;
  /** The work with the last one. Once the history is somewhere else, something else was done, and the entry is over. */
  now: Work;
  /** The work when a letter was last added. What has been taken away since may be worth having back. */
  full: Work;
  /** The length of the text when it was shortest. */
  shortest: number;
  /** The drop that has taken a part of the text out of its box, if it was dragged. What this brings into a box is the same step. */
  drop?: object | null;
}

/** So many letters, one after the other, are more than a slip that somebody corrects. */
const MUCH = 10;

export const isSame = (a: FieldValue, b: FieldValue) => JSON.stringify(a) === JSON.stringify(b);

/** How many letters of a text another one does not have, if the two differ in one place. */
function missing(from: FieldValue, to: FieldValue): number {
  const [a, b] = [[...from], [...to]];
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start++;
  let end = 0;
  while (end < most - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return a.length - start - end;
}

/**
 * Takes a new value of a field into the history, and tells which entry goes on after it. `typing` is the `inputType` of the
 * event that it came with. It is left out for what is settled at once: a tick, a choice in a list, or a text that a program
 * has filled in. `drop` is there while the browser takes a text from one box of the page to another. `valueIn` says what the
 * field has in it. If the form `hasScripts`, they have to be asked about every step.
 */
export function fillIn(
  { present, set, replace, undo }: Pick<ReturnType<typeof useHistory<Work>>, 'present' | 'set' | 'replace' | 'undo'>,
  entry: Entry | null,
  { widget, value, typing, drop, hasScripts = false }: { widget: Widget; value: FieldValue; typing?: string; drop?: object | null; hasScripts?: boolean },
  valueIn: (work: Work) => FieldValue,
): Entry | null {
  const was = valueIn(present);
  if (isSame(value, was)) return entry;
  const enter = (due: string[]): Work => ({ ...present, changes: { ...present.changes, [widget.field]: value }, ...(hasScripts && { due }) });
  const next = enter([...new Set([...present.due ?? [], widget.id])]);
  const isMore = missing(value, was) > 0;
  const begin = (from: Work): Entry => {
    const now = enter([widget.id]);
    set(() => now);
    return { widget, from, now, full: isMore ? now : from, shortest: Math.min(valueIn(from).length, value.length) };
  };
  if (typing === undefined) {
    begin(present);
    return null;
  }
  if (drop && entry?.drop === drop) {
    // Within one field it can be let go so that the text is what it was.
    replace(() => (isSame(value, valueIn(entry.from)) ? entry.from : next));
    return null;
  }
  if (typing === 'deleteByDrag') return { ...begin(present), drop };
  if (entry?.widget !== widget || entry.now !== present || entry.now === entry.from) return begin(present);

  const { from, full, shortest } = entry;
  const isBack = isSame(value, valueIn(from));
  // The browser has taken back all of it. Firefox even goes further: what is typed at the end of a text, it takes back
  // together with what was typed there before. Either way it is Undo for this step, and Redo has the whole text.
  if (typing === 'historyUndo' && (isBack || value.length < shortest)) {
    if (full !== from) replace(() => full);
    undo();
    return null;
  }
  // Whoever clears a long answer by mistake wants it back, so what was there gets a step of its own. An input method and
  // the spelling of a phone change their own words all the time, and mean nothing by it. And the arrows go past long names.
  const isOwn = !/^history|^key$|Composition|Replacement/.test(typing);
  if (isOwn && ((typing.startsWith('delete') && missing(was, value) > 1) || missing(valueIn(full), value) >= MUCH)) {
    replace(() => full);
    return begin(full);
  }
  // Nothing is left of it, and so there is no step.
  if (isBack) {
    replace(() => from);
    return { ...entry, now: from };
  }
  replace(() => next);
  return { ...entry, now: next, full: isMore ? next : full, shortest: Math.min(shortest, value.length) };
}
