import { PDFDict, PDFName, PDFRawStream, type PDFDocument, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { contentsOf, drawnOn, inside, isPicture, lookOf, notesOf, paints, resourcesOf, shownBox, type Drawn, type Limit } from './drawn.ts';
import { around, at, corners, holds, inverse, isEmpty, moved, overlap, times, without, type Box, type Matrix, type Shape } from './geometry.ts';
import { UsedResources, valuesOf, withParents } from './resources.ts';

export type { Box };

const name = PDFName.of;

/** Something that is under a box, or a part of it is. */
interface Part {
  object: PDFRawStream;
  /** Where its page draws it. None: that page cannot be read, so it may be anywhere, and all of it under a box. */
  drawn?: Drawn;
  under: Box;
}

/**
 * The pages among those to keep (zero-based) that carry something of what is under a box on another page, and do not show it.
 *
 * What several pages draw is in the file once, and each of them may show another part of it. A web page is often saved as one
 * tall picture that moves up from page to page, and a double page is cut in two by showing one half of it on each. Such a
 * page brings along all of it. A letterhead, or a picture that a page shows as well as the one with the box, is no secret.
 *
 * `boxes` are those of each page, in the measures of the file.
 */
export function carriersOf(doc: PDFDocument, boxes: ReadonlyMap<number, readonly Box[]>, kept: number[]): number[] {
  const { pages, form, hidden } = underAll(doc, boxes);
  const used = new UsedResources(form);
  return kept.filter((index) => {
    const page = pages[index]!;
    // Most pages have none of it, or show all that they have, as with a letterhead or a logo.
    if (showsAll(page, hidden.on(page, form))) return false;
    // What the page never draws stays behind. If it cannot be read, it cannot be kept as it is in any case, and the copying says so.
    const { objects, isRead } = used.on(page, notesOf(page), looksOf);
    return isRead && !showsAll(page, hidden.among(objects));
  });
}

/** What is under a box, and where it would be on a page that draws the same thing but does not show that part of it. */
export interface Beyond {
  /** With a point more on each side. Most often it lies outside the page. */
  hidden: Box;
  /** Where the page does show something of the thing: as far as its own edges, or as those that the thing is cut to there. */
  seen: Box;
}

/**
 * What is under a box and lies beyond the edges of what these pages (zero-based) show, on each of them.
 *
 * A picture of such a page still tells something of it. What a page shows is cut off at its edge only after it was brought to
 * the size of the page, and there the pixels that lie next to each other are mixed: the first ones on the next page of one
 * tall picture have something of the last ones on the page before.
 */
export function beyondOf(doc: PDFDocument, boxes: ReadonlyMap<number, readonly Box[]>, pages: number[]): Map<number, Beyond[]> {
  const { pages: all, form, hidden } = underAll(doc, boxes);
  return new Map(pages.map((index) => [index, beyondEdges(all[index]!, boxes.get(index) ?? [], hidden, form)]));
}

/** More drawings than this on one page are no document any more, or one that draws itself without end. */
const MOST = 20_000;
const EVERYWHERE: Box = [-1e9, -1e9, 1e9, 1e9];

function underAll(doc: PDFDocument, boxes: ReadonlyMap<number, readonly Box[]>) {
  const pages = doc.getPages().map(({ node }) => node);
  const hidden = new Hidden();
  // Only what is under a box matters. If no other page has any of it, none of them has to be read.
  for (const [index, own] of boxes) for (const part of partsUnder(pages[index]!, own)) hidden.add(part);
  const form = doc.catalog.lookup(name('AcroForm'));
  return { pages, form: form instanceof PDFDict ? form : undefined, hidden };
}

function partsUnder(page: PDFPageLeaf, boxes: readonly Box[]): Part[] {
  const met = new Map<PDFRawStream, boolean>();
  /** What only draws others says nothing itself. Many programs put the same q and Q around the content of every page. */
  const says = (object: PDFRawStream): boolean => {
    const known = met.get(object) ?? (isPicture(object) || paints(object));
    met.set(object, known);
    return known;
  };
  try {
    const found: { drawn: Drawn; under: readonly Box[] }[] = [];
    const add = (drawings: Iterable<Drawn>, all: readonly Box[]) => {
      for (const drawn of drawings) {
        const under = all.filter((box) => placeOf(drawn, box));
        if (under.length > 0) found.push({ drawn, under });
        if (found.length > MOST) throw new Error('Too much is drawn on this page');
      }
    };
    add(drawnOn(page), boxes);
    // The list gets longer on the way. A tile of a pattern may be under a box in any of the places where it is repeated.
    for (const { drawn, under } of found) add(inside(drawn), drawn.kind === 'pattern' ? [EVERYWHERE] : under);
    return found.filter(({ drawn }) => says(drawn.object)).flatMap(({ drawn, under }) => under.map((box) => ({ object: drawn.object, drawn, under: box })));
  } catch {
    const all = [...ownedBy(page), resourcesOf(page)].flatMap((object) => [...streamsBelow(object)]);
    return all.filter(says).map((object) => ({ object, under: EVERYWHERE }));
  }
}

/** Where on its page something is under the box, if it is. */
function placeOf({ edges, matrix, box }: Drawn, under: Box): Box | undefined {
  const place = overlap(overlap(box, under), edges ? moved(edges, matrix) : box);
  return isEmpty(place) ? undefined : place;
}

/** Whether all of these parts can be seen on the page as well. */
function showsAll(page: PDFPageLeaf, parts: Part[]): boolean {
  if (parts.length === 0) return true;
  let left = parts;
  let count = 0;
  try {
    // Goes only as deep into the drawings as it has to: a letterhead is met at once, whatever it is made of.
    for (let level: Iterable<Drawn> = drawnOn(page); ;) {
      const next: Drawn[] = [];
      for (const drawn of level) {
        left = left.filter((part) => !shows(drawn, part));
        if (left.length === 0) return true;
        next.push(drawn);
        if (++count > MOST) return false;
      }
      if (next.length === 0) return false;
      level = insideAll(next);
    }
  } catch {
    return false; // When in doubt, it does not.
  }
}

function* insideAll(drawings: Drawn[]): Generator<Drawn> {
  for (const drawn of drawings) yield* inside(drawn);
}

/** The edge of a page or a picture is seldom where it should be to the last point. Nothing can be read in what is as narrow as this. */
const SLACK = 1;
/** Drawn smaller than this in proportion, it is there to be read by whoever makes it larger, but nobody would see that it is. */
const SMALLEST = 0.5;

/** Whether the page that draws this shows the part as well as its own page would without the box. */
function shows(here: Drawn, { object, drawn, under }: Part): boolean {
  if (here.object === object) return drawn ? showsAsWell(here, drawn, under) : isWhole(here);
  // If it shows the drawing that the part is in as well as that page, then so it does whatever is drawn there.
  for (let there = drawn?.within; there; there = there.within) if (here.object === there.object) return showsAsWell(here, there, under);
  return false;
}

function isWhole({ edges, matrix, box: [left, bottom, right, top], limits }: Drawn): boolean {
  if (!edges || limits.length > 0) return false;
  return corners(edges).every((corner) => holds([left - SLACK, bottom - SLACK, right + SLACK, top + SLACK], at(corner, matrix)));
}

function showsAsWell(here: Drawn, there: Drawn, under: Box): boolean {
  const place = placeOf(there, under);
  if (!place) return true;
  const back = inverse(there.matrix);
  if (!back || !inverse(here.matrix)) return false;
  /** From the page with the box to this one, so that what is drawn on both is in the same place. */
  const move = times(back, here.matrix);
  const slack = Math.min(SLACK, (place[2] - place[0]) / 4, (place[3] - place[1]) / 4);
  const inner: Box = [place[0] + slack, place[1] + slack, place[2] - slack, place[3] - slack];
  return isAsPlain(here, there, move) && corners(inner).every((corner) => holds(here.box, at(corner, move)));
}

/** Whether what is in the box of one place can be seen there as well as in the other. */
const isAsPlain = (here: Drawn, there: Drawn, move: Matrix): boolean =>
  Math.sqrt(Math.abs(move[0] * move[3] - move[1] * move[2])) >= SMALLEST &&
  here.limits.every((limit) => there.limits.some((other) => isSameLimit(limit, other, move, here.box)));

/** Whether it hides the same on both pages: it is written in the same way, and in the same place. */
function isSameLimit(here: Limit, there: Limit, move: Matrix, page: Box): boolean {
  if (here.what !== there.what) return false;
  const back = here.matrix && inverse(here.matrix);
  if (!back || !there.matrix) return !here.matrix && !there.matrix;
  const change = times(times(back, there.matrix), move);
  return corners(page).every((corner) => Math.hypot(...at(corner, change).map((value, index) => value - corner[index]!)) < SLACK / 2);
}

/** What parts of the things on a page lie beyond the edges of what it shows, and are under a box, its own or one of another page. */
function beyondEdges(page: PDFPageLeaf, own: readonly Box[], hidden: Hidden, form: PDFDict | undefined): Beyond[] {
  if (hidden.on(page, form).length === 0) return [];
  const places = new Map<PDFRawStream, Drawn[]>();
  try {
    const all = [...drawnOn(page)];
    // The list gets longer on the way.
    for (const drawn of all) {
      all.push(...inside(drawn));
      if (all.length > MOST) throw new Error('Too much is drawn on this page');
      if (isEmpty(drawn.box) || !inverse(drawn.matrix)) continue;
      const others = places.get(drawn.object);
      if (others) others.push(drawn);
      else places.set(drawn.object, [drawn]);
    }
  } catch {
    // Nobody knows what it draws, and where. All around it may be something.
    return besides([corners(EVERYWHERE)], shownBox(page));
  }
  return [...places].flatMap(([object, drawings]) => different(hidden.among([object])).flatMap((part) => beyondEach(drawings, part, own)));
}

/** Only one of those that are the same. A sign on a map may be under the box a thousand times, and on the other page as often. */
function different(parts: Part[]): Part[] {
  return [...new Map(parts.map((part): [unknown, Part] => {
    const { drawn, under } = part;
    const place = drawn?.limits.length === 0 && placeOf(drawn, under);
    const back = place && inverse(drawn.matrix);
    // In its own measures, and with how large it is there.
    return [back ? [...moved(place, back), ...drawn.matrix.slice(0, 4)].map((value) => value.toPrecision(6)).join() : part, part];
  })).values()];
}

/** Where one part of a thing lies beyond an edge, by all the places where the page draws that thing. */
function beyondEach(drawings: Drawn[], { drawn, under }: Part, own: readonly Box[]): Beyond[] {
  const there = drawn ?? { ...drawings[0]!, box: EVERYWHERE, limits: [] };
  const place = placeOf(there, under);
  const back = inverse(there.matrix);
  if (!place || !back) return [];
  let left = [corners(place)];
  for (const here of drawings) {
    const move = times(back, here.matrix);
    // What can be seen somewhere on this page is no secret on it, but not if a box of its own is in the way.
    const isOpen = isAsPlain(here, there, move) && own.every((box) => isEmpty(overlap(overlap(moved(place, move), here.box), box)));
    if (isOpen) left = left.flatMap((shape) => without(shape, corners(here.box).map((corner) => at(corner, inverse(move)!)), SEAM));
    if (left.length === 0) return [];
  }
  return drawings.flatMap((here) => besides(left.map((shape) => shape.map((corner) => at(corner, times(back, here.matrix)))), here.box));
}

/** Where something drawn in strips is cut, one ends about where the next begins. What is as narrow as this is no gap between them. */
const SEAM = 0.1;

/** What of these shapes lies beside what can be seen. */
const besides = (shapes: Shape[], seen: Box): Beyond[] =>
  shapes.flatMap((shape) => without(shape, corners(seen), SEAM)).map((shape) => {
    const [left, bottom, right, top] = around(shape);
    return { hidden: [left - SLACK, bottom - SLACK, right + SLACK, top + SLACK], seen };
  });

/** All that is under the boxes. */
class Hidden {
  private readonly parts = new Map<PDFRawStream, Part[]>();
  /** The same by how many bytes they have. */
  private readonly byLength = new Map<number, PDFRawStream[]>();
  /** What of it each drawing and each list of them leads to. The pages may all have the same ones, and thousands of them. */
  private readonly known = new Map<PDFObject, Part[]>();

  add(part: Part): void {
    const { object } = part;
    const parts = this.parts.get(object);
    if (parts) {
      parts.push(part);
      return;
    }
    this.parts.set(object, [part]);
    const { length } = object.contents;
    this.byLength.set(length, [...(this.byLength.get(length) ?? []), object]);
  }

  /** What of it is on a page, in its list or in that of the form, whether the page draws that or not. */
  on(page: PDFPageLeaf, form: PDFDict | undefined): Part[] {
    const resources = resourcesOf(page);
    const lists = KINDS.map((kind) => resources?.lookup(kind));
    return [...[...ownedBy(page), form].flatMap((object) => this.below(object)), ...lists.flatMap((list) => this.once(list, () => valuesOf(list).flatMap((object) => this.below(object))))];
  }

  /** What of it these are. */
  among(objects: Iterable<PDFObject>): Part[] {
    return [...objects].flatMap((object) => (object instanceof PDFRawStream ? this.partsIn(object) : []));
  }

  private below(object: PDFObject | undefined): Part[] {
    return this.once(object, () => this.among(streamsBelow(object)));
  }

  /** The parts of one object, or of others with the same bytes: a program may have saved a picture once more for every page that draws it. */
  private partsIn(object: PDFRawStream): Part[] {
    const { contents } = object;
    const same = (this.byLength.get(contents.length) ?? []).filter((other) => other === object || contents.every((byte, index) => byte === other.contents[index]));
    return same.flatMap((other) => this.parts.get(other)!.map((part) => ({ ...part, object })));
  }

  private once(object: PDFObject | undefined, find: () => Part[]): Part[] {
    if (!object) return [];
    const parts = this.known.get(object) ?? find();
    this.known.set(object, parts);
    return parts;
  }
}

/** What a page has besides its list: its content, how its notes look, and the fields that they belong to. */
const ownedBy = (page: PDFPageLeaf): (PDFObject | undefined)[] => [...contentsOf(page), ...notesOf(page).flatMap((note) => [...looksOf(note), ...withParents(note)])];

/** The drawings of a note. How a box to tick looks in its other states is only what any such box brings along. */
const looksOf = (note: PDFDict): (PDFObject | undefined)[] => [lookOf(note), ...['AP', 'MK'].flatMap((key) => valuesOf(note.lookup(name(key)))), note.lookup(name('RO'))];

/** The entries that lead from a list, a drawing, a picture or a field to others of them, and the kinds of what is in a list. */
const LEADS = ['Resources', 'DR', 'SMask', 'Mask', 'G'].map(name);
const KINDS = ['XObject', 'Pattern', 'ExtGState', 'Font'].map(name);

/** This and all the pictures, drawings and patterns below it, however deep. */
export function* streamsBelow(top: PDFObject | undefined): Generator<PDFRawStream> {
  const open = [top];
  const met = new Set<PDFObject>();
  while (open.length > 0) {
    const object = open.pop();
    if (!object || met.has(object)) continue;
    met.add(object);
    if (object instanceof PDFRawStream) yield object;
    const dict = object instanceof PDFRawStream ? object.dict : object;
    if (dict instanceof PDFDict) open.push(...LEADS.map((key) => dict.lookup(key)), ...KINDS.flatMap((kind) => valuesOf(dict.lookup(kind))));
  }
}
