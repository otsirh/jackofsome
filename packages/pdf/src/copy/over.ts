import { PDFArray, PDFDict, PDFName, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { boxIn, type Look, type Step } from './drawn.ts';
import { around, overlap, type Box } from './geometry.ts';
import { hiding, SLACK, Stack } from './stack.ts';

export { isHidden, looksOn, notesOf, type Look } from './drawn.ts';
export type { Box } from './geometry.ts';

/**
 * Whether a field or a note hides something in one of these places on its page. Letters do not, nor do thin lines and what a
 * highlighter leaves: what is under them can still be read. What cannot be read here may hide anything.
 */
export function hides(page: PDFPageLeaf, { note, box, drawing, step }: Look, places: Box[]): boolean {
  const under = places.filter((place) => areOver(box, place));
  if (under.length === 0) return false;
  // Some readers make a box of a field, to type in, and give it this color, whatever its drawing looks like.
  if (hasColor(note.lookup(name('MK')), 'BG')) return true;
  if (!drawing) {
    const kind = note.lookup(name('Subtype'));
    const ground = kind instanceof PDFName ? SEEN_THROUGH.get(kind.decodeText()) : undefined;
    // Each reader has its own picture for a stamp or a pin.
    return ground === undefined || hasColor(note, ground);
  }
  const stack = new Stack(page);
  try {
    return under.some((place) => {
      for (const shape of hiding(stack.partsOf(step, place, isSeenThrough))) if (areOver(around(shape), place)) return true;
      return false;
    });
  } catch {
    return true;
  }
}

const name = PDFName.of;

/**
 * If the file has no drawing for these, readers make one of lines, of letters or of what a highlighter leaves. Some of them have
 * a ground as well, if the file gives them a color for it, and here is where.
 */
const SEEN_THROUGH: ReadonlyMap<string, string> = new Map([
  ...['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Ink', 'Caret', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Line'].map((kind) => [kind, 'IC'] as const),
  ['FreeText', 'C'], ['Widget', 'BG'],
]);

/** Whether a field or a note is in one of these places, whatever it looks like there. */
export function isIn(note: PDFDict, places: Box[]): boolean {
  const box = boxIn(note.lookup(name('Rect')));
  return box !== undefined && places.some((place) => areOver(box, place));
}

/** Whether two boxes have more in common than their edges. */
export function areOver(one: Box, other: Box): boolean {
  const [left, bottom, right, top] = overlap(one, other);
  return right - left > SLACK && top - bottom > SLACK;
}

const hasColor = (dict: unknown, key: string): boolean => {
  const color = dict instanceof PDFDict ? dict.lookup(name(key)) : undefined;
  return color instanceof PDFArray && color.size() > 0;
};

/** With these a color only makes darker what is there. What is written in black stays that. */
const DARKENING = /^\[?\s*\/(?:Multiply|Darken|ColorBurn)\b/;
/** Of what is under it, this much has to be left. */
const HALF = 0.5;

const isSeenThrough = ({ how }: Step): boolean => how.some((said) => (typeof said === 'number' ? said <= HALF : typeof said === 'string' && DARKENING.test(said)));
