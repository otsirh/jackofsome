import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { boxIn, hasColor, type Look, type Step } from './drawn.ts';
import { around, overlap, type Box, type Shape } from './geometry.ts';
import { hiding, SLACK, solid, Stack } from './stack.ts';

export { isHidden, isPicture, looksOn, notesOf, type Look } from './drawn.ts';
export { around, corners, meet, overlap, partIn, type Box, type Shape } from './geometry.ts';
export { filledBy, linesAlong } from './paths.ts';

/**
 * Whether a field or a note hides something in one of these places on its page. Letters do not, nor do thin lines and what a
 * highlighter leaves: what is under them can still be read. What cannot be read here may hide anything.
 */
export function hides(page: PDFPageLeaf, { note, box, drawing, step }: Look, places: Box[]): boolean {
  const under = places.filter((place) => areOver(box, place));
  if (under.length === 0) return false;
  // Some readers make a box of a field, to type in, and give it these colors, whatever its drawing looks like.
  const colors = note.lookup(name('MK'));
  if (hasColor(colors, 'BG') || (hasColor(colors, 'BC') && isFrameOver(boxIn(note.lookup(name('Rect')))!, frameWidth(note), under))) return true;
  if (!drawing) {
    const kind = note.lookup(name('Subtype'));
    const ground = kind instanceof PDFName ? SEEN_THROUGH.get(kind.decodeText()) : undefined;
    // Each reader has its own picture for a stamp or a pin.
    return ground === undefined || hasColor(note, ground);
  }
  const stack = new Stack(page);
  try {
    return under.some((place) => isAnyOver(hiding(stack.partsOf(step, place, isSeenThrough)), place));
  } catch {
    return true;
  }
}

/** The same for shapes that are painted there. */
export const hide = (shapes: Iterable<Shape>, place: Box): boolean => isAnyOver(solid(shapes), place);

function isAnyOver(shapes: Iterable<Shape>, place: Box): boolean {
  for (const shape of shapes) if (areOver(around(shape), place)) return true;
  return false;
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

/** Whether a frame as wide as this lies over one of these places. It is drawn along the edges of the box, on the inside. */
export function isFrameOver([left, bottom, right, top]: Box, width: number, places: Box[]): boolean {
  const sides: Box[] = [[left, bottom, left + width, top], [right - width, bottom, right, top], [left, bottom, right, bottom + width], [left, top - width, right, top]];
  return sides.some((side) => places.some((place) => areOver(side, place)));
}

/** How wide the frame of a field is. Readers take 1 if the file does not say. */
function frameWidth(note: PDFDict): number {
  const [style, older] = [note.lookup(name('BS')), note.lookup(name('Border'))];
  const said = style instanceof PDFDict ? style.lookup(name('W')) : older instanceof PDFArray && older.size() > 2 ? older.lookup(2) : undefined;
  return said instanceof PDFNumber ? said.asNumber() : 1;
}

/** Whether two boxes have more in common than their edges. */
export function areOver(one: Box, other: Box): boolean {
  const [left, bottom, right, top] = overlap(one, other);
  return right - left > SLACK && top - bottom > SLACK;
}

/** With these a color only makes darker what is there. What is written in black stays that. */
const DARKENING = /^\[?\s*\/(?:Multiply|Darken|ColorBurn)\b/;
/** Of what is under it, this much has to be left. */
export const HALF = 0.5;

const isSeenThrough = ({ how }: Step): boolean => how.some((said) => (typeof said === 'number' ? said <= HALF : typeof said === 'string' && DARKENING.test(said)));
