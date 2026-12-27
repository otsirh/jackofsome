import { writingOf, type TextBox, type Writing } from '@jackofsome/kit';
import type { Row } from './compare.ts';

/** The two texts to compare, and what is different about their files, which the texts do not show. */
export interface Versions {
  left: string;
  right: string;
  /** What was typed or pasted is in no file. It has no encoding, and the box has given it line ends of its own. */
  areFiles: boolean;
  /** Whether two files with the same text differ all the same. */
  filesDiffer: boolean;
  /** The only one of the two that starts with a byte order mark. */
  marked?: 'left' | 'right';
  /** What the two were read as, if they are in different encodings. */
  encodings?: [string, string];
}

const MARK = '\ufeff';

export function versionsOf(older: TextBox, newer: TextBox): Versions {
  const [one, other] = [older, newer].map(({ from }) => from && writingOf(from)) as [Writing?, Writing?];
  // The mark of a file is not in its text. What was pasted can have it as its first character, and then both begin with it.
  const inText = (own: Writing | undefined, beside: Writing | undefined, text: string) => !own?.hasMark && beside?.hasMark === true && text.startsWith(MARK);
  const [inLeft, inRight] = [inText(one, other, older.text), inText(other, one, newer.text)];
  // In UTF-16 every file has one, and there it is enough to name the encoding.
  const isMarked = (own?: Writing, beside?: Writing) => own?.encoding === 'UTF-8' && own.hasMark && !beside?.hasMark;
  const marked = isMarked(one, other) && !inRight ? 'left' : isMarked(other, one) && !inLeft ? 'right' : undefined;
  const encodings: Versions['encodings'] = one && other && areApart(one, other) ? [one.encoding, other.encoding] : undefined;
  return {
    left: inLeft ? older.text.slice(1) : older.text,
    right: inRight ? newer.text.slice(1) : newer.text,
    areFiles: one !== undefined && other !== undefined,
    // Once a text has been changed in its box, what is in its file is not that text any more.
    filesDiffer: one !== undefined && other !== undefined
      && (older.edited || newer.edited ? marked !== undefined || encodings !== undefined : one.checksum !== other.checksum),
    marked, encodings,
  };
}

/**
 * Plain letters are the same in all encodings but UTF-16, so a file with nothing else in it is in none that could be told apart.
 * The same file can be read in two of them: what an old one is taken for goes by the language of the page.
 */
function areApart(one: Writing, other: Writing): boolean {
  if (one.encoding === other.encoding || one.checksum === other.checksum) return false;
  return !(one.isPlain || other.isPlain) || [one, other].some(({ encoding }) => encoding.startsWith('UTF-16'));
}

/**
 * The lines that end in another way than in the old version, by their numbers in the new one: all of them if only one of the
 * two comes from Windows, or the last one if only one of the texts ends with a line end. Nothing of it is seen in the lines,
 * and whoever has made all the rest the same still has a file in which a program finds them changed.
 */
export function otherEnds(left: string, right: string, rows: Row[]): number[] {
  const lines: number[] = [];
  if (left.includes('\r') || right.includes('\r')) {
    // The last line can be without one.
    const [ofLeft, ofRight] = [left, right].map((text): string[] => text.match(/\r\n?|\n/g) ?? []) as [string[], string[]];
    const inLeft = new Set(ofLeft);
    for (const { left, right } of rows) {
      const [one, other] = [left && ofLeft[left.number - 1], right && ofRight[right.number - 1]];
      // A line that is new has none to go by, and yet it is told from the old ones if none of them ends like it.
      if (right && other && (one ? one !== other : inLeft.size > 0 && !inLeft.has(other))) lines.push(right.number);
    }
  }
  const last = rows.findLast(({ right }) => right)?.right!.number;
  if (last !== undefined && last !== lines.at(-1) && hasLastEnd(left) !== hasLastEnd(right)) lines.push(last);
  return lines;
}

const hasLastEnd = (text: string) => text.endsWith('\n') || text.endsWith('\r');
