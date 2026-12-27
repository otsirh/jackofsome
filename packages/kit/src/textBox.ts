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
  return { text, safe: text, from, edited: false, before: isBlank(box.text) ? undefined : givenWay(box), filled: box.filled + 1 };
}

export const notOpened = (box: TextBox, failure: TextBox['failure']): TextBox => ({ ...box, awaited: undefined, failure });

/** A file on its way still comes. */
export function cleared(box: TextBox): TextBox {
  return { ...emptyBox, awaited: box.awaited, before: givenWay(box), filled: box.filled + 1 };
}

/** The text that was in the box before. If the one that is there now is nowhere else either, the two change places. */
export function broughtBack(box: TextBox): TextBox {
  const { text, from } = box.before!;
  return { ...emptyBox, text, from, edited: true, before: isNowhereElse(box) ? givenWay(box) : undefined, filled: box.filled + 1 };
}

/** Once a text of the box has been copied or downloaded. By then the box may have another one, which is not `text`. */
export function savedElsewhere(box: TextBox, text: string): TextBox {
  return isNowhereElse(box) ? { ...box, safe: text } : box;
}

/** What can be brought back after the text in the box is gone. Of several texts it is the last one. */
function givenWay(box: TextBox): TextBox['before'] {
  return isNowhereElse(box) ? { text: box.text, from: box.from } : box.before;
}
