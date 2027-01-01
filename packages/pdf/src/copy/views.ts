import { PDFArray, PDFHexString, PDFName, PDFNumber, PDFString, type PDFObject, type PDFPage, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { shownBox } from './drawn.ts';
import { around, type Box, type Point } from './geometry.ts';
import { textIn } from './names.ts';

const ROTATE = PDFName.of('Rotate');

/**
 * How far pdf.js turns the page: by 0, 90, 180 or 270. A file may ask for something that is not allowed, and readers make
 * different things of that: 45 is a quarter turn to Preview on a Mac, and none to pdf.js. The new file is to look the way
 * the person saw the page, so this follows pdf.js. The entry nearest to the page counts, even an empty one, and whatever
 * is not a whole number of quarters is no turn.
 */
export function shownRotation(page: PDFPageLeaf): number {
  let nearest: PDFObject | undefined;
  page.ascend((node) => (nearest ??= node.get(ROTATE, true)));
  const angle = numberIn(page.context.lookup(nearest));
  return angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0;
}

/** To JavaScript, and so to pdf.js, a number written as a text or alone in a list is a number too. */
function numberIn(value: PDFObject | undefined): number {
  if (value instanceof PDFNumber) return value.asNumber();
  if (value instanceof PDFString || value instanceof PDFHexString) return Number(new TextDecoder('latin1').decode(value.asBytes()));
  return value instanceof PDFArray && value.size() === 1 ? numberIn(value.get(0)) : NaN;
}

/** What of a page is to be seen: in which way, and the numbers that go with that. One that is not said is up to the reader. */
export type View = [way: string, ...numbers: (number | null)[]];

/** All the ways, and how many numbers go with each of them (ISO 32000-2, table 149). */
const WAYS = new Map([['XYZ', 3], ['Fit', 0], ['FitB', 0], ['FitH', 1], ['FitBH', 1], ['FitV', 1], ['FitBV', 1], ['FitR', 4]]);

/** What a bookmark or a link wants to be seen of its page. */
export function viewIn(place: PDFArray): View {
  const way = textIn(place.lookup(1)) ?? '';
  const numbers = Array.from({ length: WAYS.get(way) ?? 0 }, (_, index) => {
    const number = place.lookup(2 + index);
    return number instanceof PDFNumber ? number.asNumber() : null;
  });
  // Something may be wrong with that, but the page is known.
  return WAYS.has(way) && !(way === 'FitR' && numbers.includes(null)) ? [way, ...numbers] : ['XYZ', null, null, null];
}

/** The corner that a page begins in, if it is shown turned by so much. From there one reads to the right and down. */
const startOf = ([left, bottom, right, top]: Box, rotation: number): Point => [rotation < 180 ? left : right, rotation % 270 === 0 ? top : bottom];

/** The place on the page that goes into the corner of the window, and how large all is. Nothing if the page or a part of it is to fill the window. */
function cornerIn([way, one = null, other = null, zoom = null]: View): [x: number | null, y: number | null, zoom: number | null] | undefined {
  if (way === 'XYZ') return [one, other, zoom];
  if (way === 'FitH' || way === 'FitBH') return [null, one, null];
  if (way === 'FitV' || way === 'FitBV') return [one, null, null];
  return undefined;
}

/** The same view on a picture of the page. That is upright and begins at zero, whichever part of its sheet the page shows and however far it is turned. */
export function onPicture(view: View, page: PDFPageLeaf, picture: PDFPage): View {
  const [box, rotation, { width, height }] = [shownBox(page), shownRotation(page), picture.getSize()];
  const [start, end] = [startOf(box, rotation), startOf(box, (rotation + 180) % 360)];
  /** How far a place is from where the page begins, if the whole way is as long as this on the picture. There is nothing outside of it. */
  const far = (axis: 0 | 1, place: number | null, whole: number) => {
    const way = (((place ?? start[axis]) - start[axis]) * whole) / (end[axis] - start[axis]);
    return Math.min(Math.max(way, 0), whole);
  };
  const at = (x: number | null, y: number | null): Point =>
    (rotation % 180 === 0 ? [far(0, x, width), height - far(1, y, height)] : [far(1, y, width), height - far(0, x, height)]);

  const corner = cornerIn(view);
  if (corner) return ['XYZ', ...at(corner[0], corner[1]), corner[2]];
  const [way, left, bottom, right, top] = view;
  return way === 'FitR' ? [way, ...around([at(left!, bottom!), at(right!, top!)])] : view;
}

/**
 * The same view on a page that has been turned further. What was to the right of a place or below it may be to its left now,
 * or above it, and nobody would look there. So the window begins at the nearest place from which all of that lies ahead.
 */
export function turned(view: View, page: PDFPage, before: number): View {
  const corner = cornerIn(view);
  const after = page.getRotation().angle;
  if (!corner || after === before) return view;
  const box = shownBox(page.node);
  const [old, start] = [startOf(box, before), startOf(box, after)];
  const at = (axis: 0 | 1) => (old[axis] === start[axis] ? corner[axis] : null) ?? start[axis];
  return ['XYZ', at(0), at(1), corner[2]];
}
