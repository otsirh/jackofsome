import { useMemo, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from 'react';
import type { Change } from './textBox.ts';

/** The text as a text box holds it. There every line end is \n, whatever it is in the file. */
export const inBox = (text: string): string => text.replace(/\r\n?/g, '\n');

interface Version {
  text: string;
  /** The same text in the box. It is kept, because to make it anew at every letter takes long in a big file. */
  box: string;
  /** What its lines end with, for a new one that has no other to go by. Where they differ, one that the box would lose. */
  lineEnd: string;
}

export interface EditedText extends Version {
  /** Those whose line ends would be lost. The box may hold one of them again: with Undo, or typed anew. */
  earlier: readonly Version[];
}

/** A text that comes into the box from elsewhere, such as from a file. */
export function opened(text: string): EditedText {
  const version = { text, box: inBox(text), lineEnd: text.match(/\r\n?/)?.[0] ?? '\n' };
  return { ...version, earlier: keep([], version) };
}

/**
 * The text after a change. `typed` is what the box holds now, and `put` what has been put into it, if it was that: what was
 * pasted, or was dragged there with the line ends that it had.
 */
export function afterChange(before: EditedText, typed: string, put = ''): EditedText {
  const { lineEnd, earlier } = before;
  const back = earlier.find(({ box }) => box === typed);
  if (back) return { ...back, earlier };
  // Nothing is left of the text. What takes its place is another one, and does not end its lines like this one.
  if (typed === '' || typed === inBox(put)) {
    const other = opened(typed && put);
    return { ...other, earlier: [...keep(earlier, before), ...other.earlier] };
  }
  return { text: lineEnd === '\n' ? typed : withLineEnds(before, typed), box: typed, lineEnd, earlier };
}

function keep(earlier: readonly Version[], { text, box, lineEnd }: Version): readonly Version[] {
  return lineEnd === '\n' ? earlier : [...earlier, { text, box, lineEnd }];
}

/**
 * A change is made in one place. So what is the same at the start of both texts, and what is the same at their end, has not
 * been touched and is taken as it was. Between the two, a line ends like the one above it.
 */
function withLineEnds({ text, box, lineEnd }: Version, typed: string): string {
  const most = Math.min(box.length, typed.length);
  const start = howMany(most, (from, to) => box.slice(from, to) === typed.slice(from, to));
  const end = howMany(most - start, (from, to) => (
    box.slice(box.length - to, box.length - from) === typed.slice(typed.length - to, typed.length - from)
  ));

  const place = placeIn(text, start);
  const above = text.slice(0, place);
  const rest = text.slice(place);
  const below = rest.slice(placeIn(rest, box.length - end - start));
  // Where no line is above, the first one below is the nearest.
  const usual = lastLineEnd(above) ?? rest.match(/\r\n?|\n/)?.[0] ?? lineEnd;
  const middle = typed.slice(start, typed.length - end).replaceAll('\n', usual);
  // Where all between a \r and a \n is deleted, the two would become one line end.
  if ((middle || above).endsWith('\r') && below.startsWith('\n')) return typed.replaceAll('\n', usual);
  return above + middle + below;
}

/** How many characters are the same, `most` at most. Halves are compared, because letter by letter takes long in a big file. */
function howMany(most: number, areSame: (from: number, to: number) => boolean): number {
  let same = 0;
  while (same < most) {
    const to = Math.ceil((same + most) / 2);
    if (areSame(same, to)) same = to;
    else most = to - 1;
  }
  return same;
}

/** Where a character of the box is in the text itself, in which a line end can be two characters. */
function placeIn(text: string, place: number): number {
  for (let at = text.indexOf('\r\n'); at !== -1 && at < place; at = text.indexOf('\r\n', at + 2)) place++;
  return place;
}

function lastLineEnd(text: string): string | undefined {
  const at = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'));
  return text.endsWith('\r\n', at + 1) ? '\r\n' : text[at];
}

/** The text that is being dragged out of a box: where it is there, and what it is with its line ends. */
let dragged: { box: HTMLTextAreaElement; start: number; end: number; text: string } | undefined;

/** What the browser calls the changes that are not typed. */
const NOT_TYPED: Record<string, Change> = { insertFromPaste: 'pasted', insertFromDrop: 'pasted', historyUndo: 'undone', historyRedo: 'undone' };

/**
 * For a text box with `text` in it. At the first letter typed, the box gives the whole text back with \n at the end of every
 * line. `onChange` gets it with the line ends that it has, and new lines get the same ones.
 */
export function useLineEnds(text: string, onChange: (text: string, how: Change) => void) {
  const [edited, setEdited] = useState(() => opened(text));
  const pasted = useRef<string>(undefined);
  // The text can have been changed from outside since the last letter: by opening a file, or by swapping two boxes.
  const now = useMemo(() => (edited.text === text ? edited : opened(text)), [edited, text]);
  return {
    // A box that is given another text than it holds, if only by its line ends, is filled anew at every letter.
    value: now.box,
    onDragStart: ({ currentTarget: box }: DragEvent<HTMLTextAreaElement>) => {
      const { selectionStart: start, selectionEnd: end } = box;
      dragged = { box, start, end, text: text.slice(placeIn(text, start), placeIn(text, end)) };
    },
    onDragEnd: () => {
      dragged = undefined;
    },
    onPaste: ({ clipboardData }: ClipboardEvent) => {
      pasted.current = inBox(clipboardData.getData('text/plain'));
    },
    onChange: ({ target, nativeEvent }: ChangeEvent<HTMLTextAreaElement>) => {
      const { inputType } = nativeEvent as InputEvent;
      const moved = inputType === 'insertFromDrop' ? dragged?.text : undefined;
      let before = now;
      if (inputType === 'deleteByDrag' && dragged?.box === target) {
        const rest = now.box.slice(0, dragged.start) + now.box.slice(dragged.end);
        // Safari tells of a text that is dragged about in its box only when it is back in. Those are changes in two places.
        if (target.value.length > rest.length) before = afterChange(now, rest);
      }
      const next = afterChange(before, target.value, moved ?? pasted.current);
      // What has come out of a box of this page is nowhere else any more.
      const how = target.value === pasted.current ? 'pastedOver' : (moved === undefined && NOT_TYPED[inputType]) || 'typed';
      pasted.current = undefined;
      setEdited(next);
      onChange(next.text, how);
    },
  };
}
