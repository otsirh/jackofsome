import type { FileFailure } from './reading.ts';

/**
 * What is in a text box, and what has to be known about it so that nothing is lost that somebody has typed. Closing the tab
 * asks about such a text, and when something else takes its place, it can be brought back. What was opened from a file or
 * pasted is still where it came from, and nobody is asked about it.
 */
export interface TextBox {
  text: string;
  /** The last text of the box that is somewhere else as well: in a file, or where it was copied from or to. */
  safe: string;
  /** The file that the text was read from. A change in the text does not alter that, but another text does. */
  from?: File;
  /** Whether somebody has changed the text since it came into the box. */
  edited: boolean;
  /** The file that the box waits for. What was given before it, or before something was typed, is not wanted any more. */
  awaited?: File;
  /** Why nothing came of the last file. */
  failure?: 'notText' | FileFailure;
  /** The last text that was nowhere else when another one took its place. */
  before?: { text: string; from?: File };
  /** How many times the box was filled with a text that nobody typed or pasted into it. */
  filled: number;
  /** The part of a large text that the box shows. Nobody can write in it then. Undefined if it has all of the text. */
  part?: Part;
}

export interface Part {
  start: number;
  end: number;
}

/*
 * A browser lays out every line of a text box, and begins anew at every letter typed. With more than this, that takes a second in
 * the slowest of them. One line of 100 MB closes the tab in Chrome, and as many lines need 7 GB of memory there (measured on
 * 2027-01-02). Safari takes more than twice as long for a text in a single line, as programs write JSON.
 */
const MOST = 3_000_000;
const MOST_IN_LINE = 1_000_000;
/** A phone is slower and has less memory. Nobody has measured how much on a real one, so this is only a guess. */
const ON_PHONE = 0.5;
/** So much is shown of one that is larger. */
const SHOWN = 100_000;

/** Whether a text is too much for a box. */
export function isLarge(text: string): boolean {
  const room = globalThis.matchMedia?.('(pointer: coarse)').matches ? ON_PHONE : 1;
  if (text.length > MOST * room) return true;
  const longest = MOST_IN_LINE * room;
  for (let start = 0; text.length - start > longest;) {
    const end = Math.max(text.lastIndexOf('\n', start + longest), text.lastIndexOf('\r', start + longest));
    if (end < start) return true;
    start = end + 1;
  }
  return false;
}

/** The part of a large text around a place in it, in whole lines if they are not too long. */
function partOf(text: string, place = 0): Part | undefined {
  if (!isLarge(text)) return undefined;
  const from = Math.max(0, Math.min(place - SHOWN / 2, text.length - SHOWN));
  const to = Math.min(text.length, from + SHOWN);
  const firstEnd = text.indexOf('\n', from - 1);
  const lastEnd = text.lastIndexOf('\n', to - 1);
  // Half of an emoji is no character.
  const whole = (at: number) => (/[\udc00-\udfff]/.test(text[at] ?? '') ? at + 1 : at);
  return {
    start: from === 0 ? 0 : firstEnd !== -1 && firstEnd < place ? firstEnd + 1 : whole(from),
    end: to === text.length ? to : lastEnd > place ? lastEnd + 1 : whole(to),
  };
}

export const emptyBox: TextBox = { text: '', safe: '', edited: false, filled: 0 };

/** Spaces and empty lines are no text that anybody would miss. */
const isBlank = (text: string) => !/\S/.test(text);
const isNowhereElse = ({ text, safe }: TextBox) => text !== safe && !isBlank(text);

/** Whether closing the tab would lose what somebody has typed. With an empty box it does not: whoever has cleared it knows. */
export function hasUnsavedText(box: TextBox): boolean {
  return isNowhereElse(box) || (box.before !== undefined && !isBlank(box.text));
}

/**
 * How a person has changed the text in the box itself. What is pasted, or dropped as text, is somewhere else too, and after
 * `pastedOver` there is nothing else in the box. What was dragged out of another box of the page is nowhere else, and counts
 * as typed. `undone` is a step back or forth.
 */
export type Change = 'typed' | 'pasted' | 'pastedOver' | 'undone';

export function changed(box: TextBox, text: string, how: Change): TextBox {
  const isElsewhere = how === 'pastedOver' || (how === 'pasted' && !isNowhereElse(box));
  // Whoever begins a new text in the empty box has seen that the old one could be brought back, and does not want it.
  const isBegun = isBlank(box.text) && !isBlank(text) && how !== 'undone';
  return {
    ...box, text, safe: isElsewhere ? text : box.safe, from: isBegun || how === 'pastedOver' ? undefined : box.from, edited: true,
    before: isBegun ? undefined : box.before, awaited: undefined, failure: undefined,
  };
}

export const awaiting = (box: TextBox, file: File): TextBox => ({ ...box, awaited: file });

export function opened(box: TextBox, text: string, from: File): TextBox {
  return { text, safe: text, from, edited: false, before: isBlank(box.text) ? undefined : givenWay(box), filled: box.filled + 1, part: partOf(text) };
}

/**
 * A large text that somebody has pasted, or dropped as a text. The box itself never gets it, so that its Undo knows nothing of
 * it, and what has given way can be brought back as after a file. `isAll` is whether nothing of that is left.
 */
export function pasted(box: TextBox, text: string, isAll: boolean): TextBox {
  const isElsewhere = isAll || !isNowhereElse(box);
  return {
    text, safe: isElsewhere ? text : box.safe, from: isAll ? undefined : box.from, edited: !isAll,
    before: isBlank(box.text) ? undefined : givenWay(box), filled: box.filled + 1, part: partOf(text),
  };
}

/** A large text with another part of it in the box: the one around this place. Of any other the box has all. */
export const showing = (box: TextBox, place: number): TextBox => (box.part ? { ...box, part: partOf(box.text, place) } : box);

/** A large text after a change that was not made in the box. What is seen of it stays where it is. */
export const rewritten = (box: TextBox, text: string): TextBox =>
  ({ ...box, text, edited: true, filled: box.filled + 1, part: partOf(text, box.part && box.part.start + SHOWN / 2) });

export const notOpened = (box: TextBox, failure: TextBox['failure']): TextBox => ({ ...box, awaited: undefined, failure });

/** A file on its way still comes. */
export function cleared(box: TextBox): TextBox {
  return { ...emptyBox, awaited: box.awaited, before: givenWay(box), filled: box.filled + 1 };
}

/** The text that was in the box before. If the one that is there now is nowhere else either, the two change places. */
export function broughtBack(box: TextBox): TextBox {
  const { text, from } = box.before!;
  return { ...emptyBox, text, from, edited: true, before: isNowhereElse(box) ? givenWay(box) : undefined, filled: box.filled + 1, part: partOf(text) };
}

/** Once a text of the box has been copied or downloaded. By then the box may have another one, which is not `text`. */
export function savedElsewhere(box: TextBox, text: string): TextBox {
  return isNowhereElse(box) ? { ...box, safe: text } : box;
}

/** What can be brought back after the text in the box is gone. Of several texts it is the last one. */
function givenWay(box: TextBox): TextBox['before'] {
  return isNowhereElse(box) ? { text: box.text, from: box.from } : box.before;
}
