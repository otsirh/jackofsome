import { asSeen, bidi } from './direction.ts';
import { lettersIn, STEERING } from './letters.ts';

/*
 * A form can have a cell for each letter of a field, as for a number or a date. The screen and the file both ask here which
 * letter goes into which cell, and how many there is room for.
 */

/** The first character of a letter that is to be seen: what only steers the text can stand before it, and has a direction of its own. */
const SEEN = new RegExp(`[^${STEERING}]`, 'u');

/** A letter with all that is on it, and the cell that it stands in, counted from the left. */
export interface InCell { text: string; cell: number }

/**
 * The letters of a text, each in its cell, as they are seen from left to right. `align` is the side that the form asks for: 0
 * is the left, 1 the middle and 2 the right. As in other readers, letters that are read from the right keep to it too: they
 * begin at the right end of the cells that they take. What has no cell is missing.
 */
export function inCells(text: string, cells: number, align: number): InCell[] {
  const letters = lettersIn(text.replace(/\s|\u0085/g, ' '), cells);
  const { levels } = bidi.getEmbeddingLevels(letters.join(''));
  let at = 0;
  const pieces = letters.map((letter) => {
    const level = levels[at + letter.search(SEEN)]!;
    at += letter.length;
    return { level, text: level % 2 ? Array.from(letter, (char) => bidi.getMirroredCharacter(char) ?? char).join('') : letter };
  });
  const first = Math.floor(((cells - letters.length) * align) / 2);
  return asSeen(pieces).map(({ text }, index) => ({ text, cell: first + index }));
}
