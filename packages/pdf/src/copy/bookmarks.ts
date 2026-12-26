import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFDocument, type PDFObject, type PDFPage, type PDFPageLeaf,
} from '@cantoo/pdf-lib';
import { breathe } from '@jackofsome/kit';
import { integerIn } from '../objects.ts';
import { numbersIn, shownBox } from './drawn.ts';
import { around, type Box, type Point } from './geometry.ts';
import { placeOf, placesIn, textIn } from './names.ts';
import { shownRotation } from './pages.ts';

const name = PDFName.of;

/**
 * A line in the list of contents that readers show beside the pages. Nothing here leads back to the document that it comes
 * from, so that one can be let go of. `Page` is what the caller knows a page by until it is there in the new document.
 */
export interface Bookmark<Page> {
  /** What it says, in which colour, and whether in bold or italics, the way a PDF writes that. */
  look: { Title: PDFString | PDFHexString; C?: number[]; F?: number };
  /** Where it leads. A heading leads nowhere. */
  place?: Place<Page>;
  /** Whether what is under it is shown from the beginning. */
  isOpen: boolean;
  under: Bookmark<Page>[];
}

interface Place<Page> {
  page: Page;
  view: View;
  /** How far the page was turned when it was seen like that. */
  rotation: number;
}

/** What of a page is to be seen: in which way, and the numbers that go with that. One that is not said is up to the reader. */
type View = [way: string, ...numbers: (number | null)[]];

/** All the ways, and how many numbers go with each of them (ISO 32000-2, table 149). */
const WAYS = new Map([['XYZ', 3], ['Fit', 0], ['FitB', 0], ['FitH', 1], ['FitBH', 1], ['FitV', 1], ['FitBV', 1], ['FitR', 4]]);

// -------------------------------------------------------------------- reading

/** A bookmark of the document, before anyone can say whether it stays. */
interface Line<Page> {
  dict: PDFDict;
  above?: Line<Page>;
  below: Line<Page>[];
  place?: Place<Page>;
  /** Something under it leads to a page that is kept. */
  isNeeded?: boolean;
}

/** What makes a bookmark lead somewhere, or do something. */
const LEADS = ['Dest', 'A', 'AA', 'SE'].map(name);

/**
 * The bookmarks of the document that lead to the pages in `kept`, which are known by their places in it. Those of them of
 * which only a picture is kept are in `pictures`.
 *
 * A bookmark that leads to another page tells what was on that one, so nothing is left of it. The same goes for one that
 * does something else, and for one of which nobody can say where it leads: a script may go to any page, and a place that is
 * not to be found may have been on a page that somebody has removed. What is under such a bookmark moves up into its place.
 * A heading, which leads nowhere by itself, stays as long as something under it does.
 *
 * The list is read the way pdf.js reads it. A bookmark counts once, where it is found first, so that a damaged list comes
 * to an end as well. It may be as long and as deep as the file is large, so nothing here calls itself.
 */
export async function bookmarksTo<Page>(
  doc: PDFDocument, kept: ReadonlyMap<number, Page>, pictures: ReadonlyMap<Page, PDFPage>,
): Promise<Bookmark<Page>[]> {
  const list = doc.catalog.lookup(name('Outlines'));
  if (!(list instanceof PDFDict)) return [];
  const placeOfLine = placesOf(doc, kept, pictures);
  const root: Line<Page> = { dict: list, below: [] };
  const lines = [root];
  const met = new Set<PDFObject>([list]);
  for (const line of lines) {
    for (const [way, above] of [['First', line], ['Next', line.above]] as const) {
      const dict = line.dict.lookup(name(way));
      if (!above || !(dict instanceof PDFDict) || met.has(dict)) continue;
      met.add(dict);
      const next: Line<Page> = { dict, above, below: [], place: placeOfLine(dict) };
      above.below.push(next);
      lines.push(next);
      for (let one = next.place && above; one && !one.isNeeded; one = one.above) one.isNeeded = true;
    }
    await breathe();
  }

  const found: Bookmark<Page>[] = [];
  // From the last to the first, because the one that is put in last is looked at next.
  const open = root.below.reverse().map((line) => ({ line, into: found }));
  for (let next = open.pop(); next; next = open.pop()) {
    const { line: { dict, place, below, isNeeded }, into } = next;
    let under = into;
    if (place || (isNeeded && !LEADS.some((key) => dict.has(key)))) {
      under = [];
      into.push({ look: lookOf(dict), place, isOpen: (integerIn(dict.lookup(name('Count'))) ?? 0) > 0, under });
    }
    for (const line of below.reverse()) open.push({ line, into: under });
    await breathe();
  }
  return found;
}

function lookOf(bookmark: PDFDict): Bookmark<unknown>['look'] {
  const [title, color, flags] = ['Title', 'C', 'F'].map((key) => bookmark.lookup(name(key)));
  const parts = numbersIn(color, 3);
  const style = flags instanceof PDFNumber ? flags.asNumber() & (1 | 2) : 0;
  return {
    Title: title instanceof PDFString || title instanceof PDFHexString ? title : PDFString.of(''),
    ...(parts?.some((part) => part !== 0) && { C: parts }),
    ...(style !== 0 && { F: style }),
  };
}

/** Tells where a bookmark leads, by the same rules as pdf.js. Nothing if that is no page that is kept. */
function placesOf<Page>(
  doc: PDFDocument, kept: ReadonlyMap<number, Page>, pictures: ReadonlyMap<Page, PDFPage>,
): (bookmark: PDFDict) => Place<Page> | undefined {
  const pages = doc.getPages();
  const places = placesIn(doc);
  // The file may list one page in several places. Of those that are kept the first one counts, so it is put in last.
  const first = new Map<PDFObject | undefined, number>();
  for (const index of [...kept.keys()].sort((one, other) => other - one)) first.set(pages[index]!.ref, index);
  /** Some programs write the number of the page instead of the page. */
  const indexOf = (page: PDFObject | undefined): number | undefined => {
    const number = integerIn(page);
    if (number === undefined) return first.get(page);
    return kept.has(number) ? number : first.get(pages[number]?.ref);
  };
  const pageOfPart = pagesOfParts();

  return (bookmark) => {
    const action = bookmark.lookup(name('A'));
    let target = action instanceof PDFDict ? action : bookmark.lookup(name('Dest'));
    if (target instanceof PDFDict) {
      if (target.lookup(name('S')) !== name('GoTo')) return undefined;
      target = target.lookup(name('D'));
    }
    const place = placeOf(target, places);
    const part = bookmark.lookup(name('SE'));
    const [page, view] = place ? [place.get(0), viewIn(place)] : part instanceof PDFDict ? [pageOfPart(part), viewOfPart(part)] : [];
    const index = indexOf(page);
    if (index === undefined || !view) return undefined;

    const [own, { node }] = [kept.get(index)!, pages[index]!];
    const picture = pictures.get(own);
    return picture ? { page: own, view: onPicture(view, node, picture), rotation: 0 } : { page: own, view, rotation: shownRotation(node) };
  };
}

function viewIn(place: PDFArray): View {
  const way = textIn(place.lookup(1)) ?? '';
  const numbers = Array.from({ length: WAYS.get(way) ?? 0 }, (_, index) => {
    const number = place.lookup(2 + index);
    return number instanceof PDFNumber ? number.asNumber() : null;
  });
  // Something may be wrong with that, but the page is known.
  return WAYS.has(way) && !(way === 'FitR' && numbers.includes(null)) ? [way, ...numbers] : ['XYZ', null, null, null];
}

/** The upper left corner of a part of the structure, if it says where it is. */
function viewOfPart(part: PDFDict): View {
  const layout = part.lookup(name('A'));
  const box = layout instanceof PDFDict ? numbersIn(layout.lookup(name('BBox')), 4) : undefined;
  return ['XYZ', box?.[0] ?? null, box?.[3] ?? null, null];
}

/**
 * How many parts of the structure are looked at in one document. It takes one or two to find the page of a chapter. But
 * somebody may make a file in which each bookmark leads to a hundred thousand of them, and none of those is on a page.
 */
const MOST_PARTS = 1_000_000;

/** Tells on which page a part of the structure is, such as a chapter or a paragraph. */
function pagesOfParts(): (part: PDFDict) => PDFRef | undefined {
  let left = MOST_PARTS;
  return (part) => {
    for (const one of partsAround(part)) {
      const page = one?.get(name('Pg'));
      if (page instanceof PDFRef) return page;
      if (--left <= 0) break;
    }
    return undefined;
  };
}

/**
 * Where pdf.js looks for the page, in this order: in the part itself, in what is inside it, from the outer parts to the inner
 * ones, and in what it is inside of. Nothing stands for something that is no part, or was there before.
 */
function* partsAround(part: PDFDict): Generator<PDFDict | undefined> {
  yield part;
  const parts = [part];
  const met = new Set<PDFObject | undefined>(parts);
  for (const outer of parts) {
    const inside = outer.lookup(name('K'));
    for (const entry of inside instanceof PDFArray ? inside.asArray() : [inside]) {
      const inner = outer.context.lookup(entry);
      const isNew = inner instanceof PDFDict && !met.has(inner);
      if (isNew) {
        met.add(inner);
        parts.push(inner);
      }
      yield isNew ? inner : undefined;
    }
  }
  let outer = part.lookup(name('P'));
  for (let level = 0; level < 40 && outer instanceof PDFDict; level++) {
    yield outer;
    outer = outer.lookup(name('P'));
  }
}

// --------------------------------------------------------- what is to be seen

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
function onPicture(view: View, page: PDFPageLeaf, picture: PDFPage): View {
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
function turned(view: View, page: PDFPage, before: number): View {
  const corner = cornerIn(view);
  const after = page.getRotation().angle;
  if (!corner || after === before) return view;
  const box = shownBox(page.node);
  const [old, start] = [startOf(box, before), startOf(box, after)];
  const at = (axis: 0 | 1) => (old[axis] === start[axis] ? corner[axis] : null) ?? start[axis];
  return ['XYZ', at(0), at(1), corner[2]];
}

// -------------------------------------------------------------------- writing

/** Puts bookmarks into a document that has none yet. The pages that they lead to are in `ready`, turned the way they stay. */
export async function addBookmarks<Page>(
  { catalog, context }: PDFDocument, bookmarks: Bookmark<Page>[], ready: ReadonlyMap<Page, PDFPage>,
): Promise<void> {
  if (bookmarks.length === 0) return;
  interface Written {
    ref: PDFRef;
    dict: PDFDict;
    above?: Written;
    under: Bookmark<Page>[];
    isOpen: boolean;
    /** How many are seen under it once it is open. */
    count: number;
  }
  const root: Written = { ref: context.nextRef(), dict: context.obj({ Type: 'Outlines' }), under: bookmarks, isOpen: true, count: 0 };
  const all = [root];
  for (const above of all) {
    context.assign(above.ref, above.dict);
    let last: Written | undefined;
    for (const { look, place, isOpen, under } of above.under) {
      const page = place && ready.get(place.page)!;
      const dict = context.obj({ ...look, Parent: above.ref, Prev: last?.ref, Dest: page && [page.ref, ...turned(place.view, page, place.rotation)] });
      const next = { ref: context.nextRef(), dict, above, under, isOpen, count: 0 };
      if (last) last.dict.set(name('Next'), next.ref);
      else above.dict.set(name('First'), next.ref);
      last = next;
      all.push(next);
      await breathe();
    }
    if (last) above.dict.set(name('Last'), last.ref);
  }
  // From the last to the first, so that all that is under one has been counted before.
  for (let index = all.length - 1; index >= 0; index--) {
    const { dict, above, isOpen, count } = all[index]!;
    if (count > 0) dict.set(name('Count'), PDFNumber.of(isOpen ? count : -count));
    if (above) above.count += 1 + (isOpen ? count : 0);
  }
  catalog.set(name('Outlines'), root.ref);
}
