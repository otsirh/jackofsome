import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { isSameStep } from './carriers.ts';
import { boxIn, hasColor, type Drawn, type Look, type Painted, type Step } from './drawn.ts';
import { around, at, corners, inverse, overlap, SAME, type Box, type Shape } from './geometry.ts';
import { hiding, openIn, SEAM, SLACK, solid, Stack } from './stack.ts';

export { boxIn, isHidden, isPicture, looksOn, notesOf, withDrawing, type Look } from './drawn.ts';
export { around, corners, meet, overlap, partIn, type Box, type Shape } from './geometry.ts';
export { filledBy, linesAlong } from './paths.ts';

/**
 * Whether a field or a note hides something in one of these places on its page. Letters do not, nor do thin lines and what a
 * highlighter leaves: what is under them can still be read. What cannot be read here may hide anything.
 */
export function hides(page: PDFPageLeaf, look: Look, places: Box[]): boolean {
  const { note, box, drawing } = look;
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
  return isPaintedOver(page, look, under);
}

/** Whether the drawing alone hides something there, whatever colors the file gives the field besides. `thin` is how wide a line may be that hides nothing. */
export function isPaintedOver(page: PDFPageLeaf, { step }: Look, places: Box[], thin?: number): boolean {
  const stack = new Stack(page);
  try {
    return places.some((place) => isAnyOver(hiding(stack.partsOf(step, place, isSeenThrough), thin), place));
  } catch {
    return true;
  }
}

/** What can be seen of a drawing that lies under these other ones, in pieces and in its own measures. Under what cannot be read here, that is nothing. */
export function seenUnder(page: PDFPageLeaf, { box, step }: Look, others: Look[]): Shape[] {
  const stack = new Stack(page);
  const hidden = others.flatMap((other) => {
    try {
      return [...hiding(stack.partsOf(other.step, box, isSeenThrough))];
    } catch {
      return [corners(other.box)];
    }
  });
  const back = inverse((step as Drawn).matrix);
  return back ? openIn(box, hidden).map((piece) => corners(piece).map((corner) => at(corner, back))) : [];
}

/** The same for shapes that are painted there. */
export const hide = (shapes: Iterable<Shape>, place: Box, thin?: number): boolean => isAnyOver(solid(shapes, thin), place);

/** Many programs draw a tick or a cross with a pen that is up to 2 wide. It goes across what is under it, and that can still be read. */
export const PEN = 2 + SEAM;

/**
 * Other programs write the mark of a button. It is a letter, but if it is a dot, a square, a diamond or a star, nobody can read
 * what is under it. In the font for that they are these letters.
 */
export const isSolidMark = (letters: string): boolean => /^[lnuH]$/.test(letters);

/** Where the mark of a button is, however it is drawn: in the middle. */
export function markIn([left, bottom, right, top]: Box): Box {
  const [x, y, reach] = [(left + right) / 2, (bottom + top) / 2, Math.min(right - left, top - bottom) / 4];
  return [x - reach, y - reach, x + reach, y + reach];
}

function isAnyOver(shapes: Iterable<Shape>, place: Box): boolean {
  for (const shape of shapes) if (areOver(around(shape), place)) return true;
  return false;
}

/**
 * How far these looks of one field are the same from the beginning. For each of them it is where that ends in its own content.
 * Whatever is painted up to there is painted in all of them, in the same place, the same way and the same color. Letters are
 * never among it, nor is anything that comes after them.
 */
export function alikeAtFirst(page: PDFPageLeaf, looks: Look[]): number[] {
  let all: Painted[][];
  try {
    const stack = new Stack(page);
    all = looks.map(({ step }) => [...stack.allIn(step as Drawn)]);
  } catch {
    return looks.map(() => 0);
  }
  const [first = []] = all;
  let count = 0;
  while (count < first.length && all.every((painted) => painted[count] && isAlike(painted[count]!, first[count]!))) count++;
  // A command may paint more than one thing, and it is in as a whole or not at all.
  while (count > 0 && all.some((painted) => painted[count]?.at === painted[count - 1]!.at)) count--;
  return all.map((painted) => painted[count - 1]?.at ?? 0);
}

function isAlike(one: Painted, other: Painted): boolean {
  if (one.kind === 'letters' || other.kind === 'letters') return false;
  return isSameStep(one, other, SAME, one.box) && isSameStep(other, one, SAME, other.box)
    && [0, 1].every((part) => String(one.color?.[part]) === String(other.color?.[part]));
}

/** Where there is anything of a look: letters too, and thin lines. If nobody can tell, that is all over its place. */
export function spotsOf(page: PDFPageLeaf, { box, step }: Look): Box[] {
  try {
    return [...new Stack(page).allIn(step as Drawn)].flatMap(({ shapes }) => shapes()).map(around);
  } catch {
    return [box];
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
