import { linesIn } from './breakLines.ts';
import { FROM_RIGHT } from './direction.ts';

/*
 * A text that a person writes on a page or on a picture. Its lines go on in the next one where the page ends. What comes
 * out of it here is shown on the screen and written into the file, so the two have the same lines.
 */

/**
 * A text without what a box for typing shows in another way than it is drawn. Word has a sign of its own for a new line, and
 * only some browsers begin one there, and only in the box. A tab, as between the cells of a table, is as wide there as the
 * browser likes, and on a canvas it is a single space. And a soft hyphen ends a line in the box alone.
 */
export const plainLines = (text: string): string =>
  text.replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n').replaceAll('\t', '    ').replaceAll('\u00ad', '');

/** How high a line is, in letters of a size of 1. */
export const LINE_HEIGHT = 1.2;

/** What is worked out in two ways can differ in the last digits. */
const LAST_DIGITS = 1e-6;

/** How wide a line is in letters of this size. */
export type MeasureLine = (line: string, size: number) => number;

export interface TextBlock {
  /** What each line shows. What has no room is missing. */
  lines: string[];
  isWhole: boolean;
  size: number;
  width: number;
  height: number;
  /** A box in which the browser breaks the same lines is at least as wide as the first of these, and narrower than the second. */
  widest: number;
  next: number;
}

/**
 * Breaks a text into lines for a page with so much room. `sizes` are those that its letters can have, the larger ones
 * first. They get the first one in which all of the text has room, or else the last.
 */
export function fitBlock(text: string, sizes: number[], { width, height }: { width: number; height: number }, measure: MeasureLine): TextBlock {
  const inSize = (size: number): TextBlock => {
    const lineHeight = LINE_HEIGHT * size;
    const rows = Math.floor(height / lineHeight + LAST_DIGITS);
    const { paragraphs, isWhole, widest, next } = linesIn(text, width + LAST_DIGITS, Math.max(1, rows), (line) => measure(line, size));
    const lines = paragraphs.flat();
    const isWide = (line: string) => measure(line.trimEnd(), size) > width + LAST_DIGITS;
    return {
      lines: paragraphs.flatMap(steer),
      isWhole: isWhole && rows > 0 && !lines.some(isWide),
      size,
      // Spaces at the end of a line hang over the edge.
      width: Math.min(width, lines.reduce((most, line) => Math.max(most, measure(line, size)), 0)),
      height: lines.length * lineHeight,
      widest,
      next,
    };
  };

  const asked = inSize(sizes[0]!);
  if (asked.isWhole || sizes.length === 1) return asked;
  let block = inSize(sizes.at(-1)!);
  // The smaller the letters, the less room a text needs. So each size that is tried leaves half of the others.
  let [tooLarge, small] = [0, sizes.length - 1];
  while (block.isWhole && small - tooLarge > 1) {
    const middle = Math.floor((tooLarge + small) / 2);
    const tried = inSize(sizes[middle]!);
    if (tried.isWhole) [block, small] = [tried, middle];
    else tooLarge = middle;
  }
  return block;
}

/** So many letters, in all the texts together, take a few megabytes. */
const MOST_REMEMBERED = 1_000_000;

/**
 * Remembers the texts that were broken into lines last. They are asked for again at every step of a drag, and a long one
 * takes its time. The key names all that the lines depend on, with the text in it.
 */
export function rememberBlocks(): (key: string, work: () => TextBlock) => TextBlock {
  const known = new Map<string, TextBlock>();
  let letters = 0;
  return (key, work) => {
    let block = known.get(key);
    if (!block) {
      known.set(key, (block = work()));
      letters += key.length;
      // With every letter that is typed there is another text. The ones from before go, but never the one just asked for.
      for (const [old] of known) {
        if (letters <= MOST_REMEMBERED || old === key) break;
        known.delete(old);
        letters -= old.length;
      }
    }
    return block;
  };
}

/** What gives a line its direction: a letter, or a mark in place of one. */
const STRONG = /[\p{L}\u061c\u200e\u200f]/u;
const ALL_STRONG = new RegExp(STRONG, 'gu');
/** Arabic and the scripts next to it. They also turn round the numbers that follow, which Hebrew does not. */
const LIKE_ARABIC = /[\u0600-\u07bf\u0860-\u08ff\ufb50-\ufefc]/;
/** The mark that does the same as this letter, and is not seen. */
const markFor = (letter = '') => letter && (!FROM_RIGHT.test(letter) ? '\u200e' : LIKE_ARABIC.test(letter) ? '\u061c' : '\u200f');

/**
 * The lines of a paragraph, ready to be shown each by itself. Where a line starts, and on which side its signs and
 * numbers stand, also depends on the letters around it. They are in other lines, so marks take their place.
 */
export function steer(lines: string[]): string[] {
  if (lines.length < 2 || !lines.some((line) => FROM_RIGHT.test(line))) return lines;
  const strong = lines.map((line) => line.match(ALL_STRONG) ?? []);
  const first = markFor(strong.find(({ length }) => length > 0)?.[0]);
  let before = '';
  return lines.map((line, index) => {
    const after = markFor(strong.slice(index + 1).find(({ length }) => length > 0)?.[0]);
    const steered = first + before + line + after;
    before = markFor(strong[index]!.at(-1)) || before;
    return steered;
  });
}

/** Whether a line starts from the right. */
export const isFromRight = (line: string): boolean => FROM_RIGHT.test(STRONG.exec(line)?.[0] ?? '');

/** As many ems have room for some thirty letters. */
const LEAST_ROOM = 16;

/**
 * How wide the lines of a text can be in letters of this size. They go on to the edge of the page, which is `toEdge` from
 * where the text starts. Next to the edge that would be a column of single letters, so there the text gets more room, if
 * the page has it, and moves away from the edge.
 *
 * `broken` is about a text that has lines broken here already, in letters of another size. If it was moved since, away
 * from the edge or up to it, its lines stay as they are, until larger letters take them to the edge.
 */
export function roomFor({ toEdge, width }: { toEdge: number; width: number }, size: number, broken?: { room: number; size: number }): number {
  const room = (size: number) => Math.min(width, Math.max(toEdge, LEAST_ROOM * size));
  if (!broken || Math.abs(broken.room - room(broken.size)) < LAST_DIGITS) return room(size);
  return Math.min(broken.room < room(broken.size) ? room(size) : width, (broken.room * size) / broken.size);
}
