import { PDFDict, PDFName, PDFRawStream, type PDFDocument, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { contentsOf, isDrawn, isPicture, lookOf, notesOf, once, paints, PICTURE, resourcesOf, shownBox, type Drawn, type Limit, type Step } from './drawn.ts';
import { around, at, common, corners, holds, inset, inverse, isEmpty, isNothing, meet, moved, overlap, partIn, sizeOf, times, widthOf, without, type Box, type Matrix, type Shape } from './geometry.ts';
import { UsedResources, valuesOf, withParents } from './resources.ts';
import { hiding, MOST, openIn, SEAM, SLACK, Stack } from './stack.ts';

export type { Box };

const name = PDFName.of;

/** Something that is under a box, or a part of it is. */
interface Part {
  object: PDFRawStream;
  /** Where its page draws it. None: that page cannot be read, so it may be anywhere, and all of it under a box. */
  drawn?: Drawn;
  under: Box;
  /** All that its page paints. */
  stack: Stack;
  /** What of that lies on top of it, by `keyOf`. */
  covers: () => ReadonlyMap<unknown, Step[]>;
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
  /** Where the page does show something of the thing: as far as its own edges, those that the thing is cut to there, or those of what lies on top of it. */
  seen: Box;
  /** Of a picture, where all of it would be. */
  picture?: Box;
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
  const stack = new Stack(page);
  try {
    const found: { drawn: Drawn; under: readonly Box[] }[] = [];
    const add = (drawings: Iterable<Drawn>, all: readonly Box[]) => {
      for (const drawn of drawings) {
        const under = all.filter((box) => placeOf(drawn, box));
        if (under.length > 0) found.push({ drawn, under });
        if (found.length > MOST) throw new Error('Too much is drawn on this page');
      }
    };
    add(stack.drawnIn(), boxes);
    // The list gets longer on the way. A tile of a pattern may be under a box in any of the places where it is repeated.
    for (const { drawn, under } of found) add(stack.drawnIn(drawn), drawn.kind === 'pattern' ? [EVERYWHERE] : under);
    return found.filter(({ drawn }) => says(drawn.object)).flatMap(({ drawn, under: all }) =>
      all.map((under) => ({ object: drawn.object, drawn, under, stack, covers: once(() => coversOf({ drawn, under, stack })) })));
  } catch {
    const all = [...ownedBy(page), resourcesOf(page)].flatMap((object) => [...streamsBelow(object)]);
    return all.filter(says).map((object) => ({ object, under: EVERYWHERE, stack, covers: () => new Map() }));
  }
}

/** Where on its page something is under the box, if it is. */
function placeOf({ edges, matrix, box }: Drawn, under: Box): Shape | undefined {
  const place = overlap(box, under);
  if (isEmpty(place)) return undefined;
  const shape = edges ? partIn(corners(edges).map((corner) => at(corner, matrix)), place) : corners(place);
  return isNothing(shape) ? undefined : shape;
}

/** Whether all of these parts can be seen on the page as well. */
function showsAll(page: PDFPageLeaf, parts: Part[]): boolean {
  if (parts.length === 0) return true;
  const stack = new Stack(page);
  /** What is on the page itself, then what is drawn in that, and so on. It is read only as deep as it has to be: a letterhead is met at once, whatever it is made of. */
  const levels: Map<PDFRawStream, Drawn[]>[] = [];
  const level = (depth: number) => (levels[depth] ??= byObject(depth === 0 ? stack.drawnIn() : [...levels[depth - 1]!.values()].flat().flatMap((drawn) => drawnIn(drawn, stack))));
  const find = (part: Part): Shown | undefined => {
    for (let depth = 0; level(depth).size > 0; depth++) {
      const found = shownAmong(part, level(depth), stack);
      if (found) return found;
    }
    return undefined;
  };
  try {
    return alike(parts).every((same) => {
      // If one of them can be seen with nothing at all on top of it, so can the others.
      let isClear = false;
      return same.every((part) => {
        const found = isClear || find(part);
        if (typeof found === 'object' && same.length > 1) isClear = isOpen(hiddenOf(found.here, found.there, part.under, stack));
        return found;
      });
    });
  } catch {
    // When in doubt, it does not.
    return false;
  }
}

/** What is drawn in a drawing. What is in a pattern can be seen wherever a whole cell of it is, and it may be hidden in one place and not in another. */
function drawnIn(drawn: Drawn, stack: Stack): Drawn[] {
  const open = drawn.kind === 'pattern' ? openIn(drawn.box, hiding(stack.over(drawn, drawn.box))) : [];
  return [drawn, ...open.map((box) => ({ ...drawn, box }))].flatMap((place) => stack.drawnIn(place));
}

function byObject(drawings: Iterable<Drawn>): Map<PDFRawStream, Drawn[]> {
  const places = new Map<PDFRawStream, Drawn[]>();
  for (const drawn of drawings) {
    const others = places.get(drawn.object);
    if (others) others.push(drawn);
    else places.set(drawn.object, [drawn]);
  }
  return places;
}

/** The place on this page and the one on the page with the box. */
interface Shown {
  here: Drawn;
  there: Drawn;
}

/** In which of these places the part can be seen, if in any. */
function shownAmong(part: Part, places: ReadonlyMap<PDFRawStream, Drawn[]>, stack: Stack): Shown | undefined {
  const { object, drawn, under } = part;
  const all = places.get(object) ?? [];
  const here = drawn ? nearestFirst(all, drawn).find((here) => isBlank(here, part, hiddenOf(here, drawn, under, stack, part))) : all.find((here) => isWhole(here, stack));
  if (here) return { here, there: drawn ?? here };
  // If the page shows the drawing that the part is in as well as the other one, then so it does whatever is drawn there.
  for (let there = drawn?.within; there; there = there.within) {
    const here = places.get(there.object)?.find((here) => isOpen(hiddenOf(here, there!, under, stack, part)));
    if (here) return { here, there };
  }
  return undefined;
}

/** Pages are often alike, and where the other one has something, this one most often has it as well. */
function nearestFirst(places: Drawn[], { matrix: [,,,, x, y] }: Drawn): Drawn[] {
  let nearest: Drawn | undefined;
  let least = Infinity;
  for (const place of places) {
    const far = Math.abs(place.matrix[4] - x) + Math.abs(place.matrix[5] - y);
    if (far < least) [nearest, least] = [place, far];
  }
  return nearest ? [nearest, ...places] : places;
}

/**
 * Where something lies on top of what is under the box, in the place where this page would show it. What lies there on the
 * page of the `part` as well does not count. Undefined if there is no such place.
 */
function hiddenOf(here: Drawn, there: Drawn, under: Box, stack: Stack, part?: Part): Generator<Shape> | undefined {
  const place = placeOn(here, there, under);
  if (!place) return undefined;
  const { shape, move } = place;
  const isKnown = part && alsoOver(part, move, around(placeOf(there, under)!));
  return (function* () {
    for (const other of hiding(stack.over(here, around(shape), isKnown))) {
      const hidden = common(shape, other);
      if (!isNothing(hidden)) yield hidden;
    }
  })();
}

const isOpen = (hidden: Generator<Shape> | undefined): boolean => hidden?.next().done === true;

/**
 * Whether there is nothing to be seen in these places. A letterhead is often a drawing as large as the page, with nothing in
 * the middle, and there a photo or a table does not hide any of it. That holds only for a drawing that both pages have in the
 * same place, for whoever looks at the others sees where it has something. Of any other nobody is to be told.
 */
function isBlank(here: Drawn, { drawn, stack }: Part, places: Generator<Shape> | undefined): boolean {
  if (!places) return false;
  const back = inverse(drawn!.matrix);
  const isStanding = (drawn!.kind === 'drawing' || drawn!.kind === 'content') && back !== undefined && isStill(times(back, here.matrix), here.box);
  for (const place of places) {
    if (!isStanding || stack.inkOf(drawn!).some((ink) => widthOf(common(place, ink)) > Math.min(SLACK, widthOf(ink) / 2))) return false;
  }
  return true;
}

/** Tells of what lies on top of something whether it lies there in the same way on the page with the box. Then that much of it is no secret, or it is one on both. */
const alsoOver = ({ covers }: Part, move: Matrix, place: Box) => (step: Step): boolean =>
  covers().get(keyOf(step))?.some((other) => isSameStep(step, other, move, moved(place, move))) ?? false;

/** What lies on top of something there. */
function coversOf({ drawn, under, stack }: Pick<Part, 'drawn' | 'under' | 'stack'>): ReadonlyMap<unknown, Step[]> {
  const covers = new Map<unknown, Step[]>();
  for (const step of drawn ? stack.over(drawn, around(placeOf(drawn, under)!)) : []) {
    const others = covers.get(keyOf(step));
    if (others) others.push(step);
    else covers.set(keyOf(step), [step]);
  }
  return covers;
}

/** Much may lie on top of something, and few of it is as long. */
function keyOf(step: Step): unknown {
  const what = whatIs(step);
  return step.kind === 'paint' && what instanceof PDFRawStream ? what.contents.length : what;
}

const whatIs = (step: Step): unknown => (isDrawn(step) ? step.object : step.what());

/** Whether it is painted here over all of the place that it is painted over there, and in the same way. */
export function isSameStep(here: Step, there: Step, move: Matrix, place: Box): boolean {
  const [what, other] = [whatIs(here), whatIs(there)];
  const back = inverse(move);
  const [left, bottom, right, top] = there.box;
  return (what === other || (here.kind === 'paint' && isSamePicture(what as PDFObject, other as PDFObject))) && back !== undefined
    && isSameLimit({ what: 0, matrix: here.matrix }, { what: 0, matrix: there.matrix }, move, here.box)
    && here.how.length === there.how.length && here.how.every((value, index) => value === there.how[index])
    // It hides less there if something hides a part of it.
    && there.limits.every((limit) => here.limits.some((same) => isSameLimit(same, limit, move, here.box)))
    && corners(overlap(here.box, place)).every((corner) => holds([left - SLACK, bottom - SLACK, right + SLACK, top + SLACK], at(corner, back)));
}

/** A program may have saved a picture once more for every page that draws it, and what is see-through in it as well (see `masksOf`). */
const isSamePicture = (one: PDFObject | undefined, other: PDFObject | undefined, masks = ['SMask', 'Mask']): boolean =>
  one === other || (one instanceof PDFRawStream && other instanceof PDFRawStream
    ? haveSameBytes(one, other) && masks.every((key) => isSamePicture(one.dict.lookup(name(key)), other.dict.lookup(name(key)), []))
    : String(one) === String(other));

/** Drawn smaller than this in proportion, it is there to be read by whoever makes it larger, but nobody would see that it is. */
const SMALLEST = 0.5;

/** For something that is all under a box, as far as anybody knows. */
function isWhole(here: Drawn, stack: Stack): boolean {
  const { edges, matrix, box: [left, bottom, right, top], limits } = here;
  if (!edges || limits.length > 0) return false;
  const place = corners(edges).map((corner) => at(corner, matrix));
  return place.every((corner) => holds([left - SLACK, bottom - SLACK, right + SLACK, top + SLACK], corner))
    && [...hiding(stack.over(here, around(place)))].every((other) => isNothing(common(place, other)));
}

interface Place {
  shape: Shape;
  /** From the page with the box to this one, so that what is drawn on both is in the same place. */
  move: Matrix;
}

/** Where this page would show the part as well as its own page would without the box, if nothing lay on top of it. */
function placeOn(here: Drawn, there: Drawn, under: Box): Place | undefined {
  const place = placeOf(there, under);
  const back = inverse(there.matrix);
  if (!place || !back || !inverse(here.matrix)) return undefined;
  const move = times(back, here.matrix);
  const shape = inset(place, Math.min(SLACK, widthOf(place) / 4)).map((corner) => at(corner, move));
  return isAsPlain(here, there, move) && shape.every((corner) => holds(here.box, corner)) ? { shape, move } : undefined;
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
  return isStill(times(times(back, there.matrix), move), page);
}

/** Whether nothing in the box gets to another place. */
const isStill = (move: Matrix, box: Box): boolean =>
  corners(box).every((corner) => Math.hypot(...at(corner, move).map((value, index) => value - corner[index]!)) < SLACK / 2);

/** What parts of the things on a page lie beyond the edges of what it shows, and are under a box, its own or one of another page. */
function beyondEdges(page: PDFPageLeaf, own: readonly Box[], hidden: Hidden, form: PDFDict | undefined): Beyond[] {
  if (hidden.on(page, form).length === 0) return [];
  const stack = new Stack(page);
  const all: Drawn[] = [];
  try {
    all.push(...stack.drawnIn());
    // The list gets longer on the way.
    for (const drawn of all) {
      all.push(...stack.drawnIn(drawn));
      if (all.length > MOST) throw new Error('Too much is drawn on this page');
    }
  } catch {
    // Nobody knows what it draws, and where. All around it may be something.
    return besides([corners(EVERYWHERE)], shownBox(page));
  }
  const places = byObject(all.filter(({ box, matrix }) => !isEmpty(box) && inverse(matrix)));
  return [...places].flatMap(([object, drawings]) => alike(hidden.among([object])).flatMap((same) => beyondEach(drawings, same, own, stack)));
}

/** Those together that are the same. A sign on a map may be under the box a thousand times, and on the other page as often. */
function alike(parts: Part[]): Part[][] {
  const groups = new Map<unknown, Part[]>();
  const numbers = new Map<PDFRawStream, number>();
  for (const part of parts) {
    const { object, drawn, under } = part;
    const number = numbers.get(object) ?? numbers.size;
    numbers.set(object, number);
    const place = drawn?.limits.length === 0 && placeOf(drawn, under);
    const back = place && inverse(drawn.matrix);
    // In its own measures, and with how large it is there.
    const key = back ? [number, ...[...place.flatMap((corner) => at(corner, back)), ...drawn.matrix.slice(0, 4)].map((value) => value.toPrecision(6))].join() : part;
    const others = groups.get(key);
    if (others) others.push(part);
    else groups.set(key, [part]);
  }
  return [...groups.values()];
}

/** Where one part of a thing, or several that are alike, lies beyond an edge, by all the places where the page draws that thing. */
function beyondEach(drawings: Drawn[], same: Part[], own: readonly Box[], stack: Stack): Beyond[] {
  const [part] = same as [Part];
  const { drawn, under } = part;
  const there = drawn ?? { ...drawings[0]!, box: EVERYWHERE, limits: [] };
  const place = placeOf(there, under);
  const back = inverse(there.matrix);
  if (!place || !back) return [];
  const all = drawings.map((here) => {
    const move = times(back, here.matrix);
    const area = around(place.map((corner) => at(corner, move)));
    const over = [...stack.over(here, area, same.length === 1 ? alsoOver(part, move, around(place)) : undefined)];
    return { here, move, area, ...windowsOf(here.box, over, stack.sheet) };
  });
  /** What of these shapes cannot be seen in the windows of a place. */
  const beside = (shapes: Shape[], windows: Box[], move: Matrix) =>
    windows.reduce((rest, box) => rest.flatMap((shape) => without(shape, corners(box).map((corner) => at(corner, inverse(move)!)), SEAM)), shapes);
  let left = [place];
  for (const { here, move, area, open } of all) {
    // What can be seen somewhere on this page is no secret on it, but not if a box of its own is in the way.
    if (isAsPlain(here, there, move) && own.every((box) => isEmpty(overlap(overlap(area, here.box), box)))) left = beside(left, open, move);
    if (left.length === 0) return [];
  }
  return all.flatMap(({ here, move, open, sheer, outside }) => {
    const onPage = (shapes: Shape[]) => shapes.map((shape) => shape.map((corner) => at(corner, move)));
    const edges = [{ windows: open, shapes: left }, ...sheer.map((windows) => ({ windows, shapes: beside(left, windows, move) }))].flatMap(({ windows, shapes }) => {
      // Each of many windows only has to know what is right behind its own edges.
      const isNear = ({ hidden, seen }: Beyond) => windows.length === 1 || meet(hidden, wider(seen, FAR));
      return windows.flatMap((box) => besides(onPage(shapes), box)).filter(isNear);
    });
    const cut = outside.length > 0 ? onPage(left).map((shape) => partIn(shape, here.box)).filter((shape) => !isNothing(shape)).map(around) : [];
    const ends = cut.flatMap((hidden) => outside.filter((seen) => meet(hidden, wider(seen, SLACK))).map((seen): Beyond => ({ hidden, seen })));
    return [...edges, ...ends].map((one) => (here.kind === 'picture' ? { ...one, picture: moved(PICTURE, here.matrix) } : one));
  });
}

/** Nobody goes through more things than this one by one. */
const SEVERAL = 20;

/**
 * Where there is something to be seen of a thing, by all that lies `over` it. What lies on top has edges as well. But along
 * one that is round or turned nobody can say which pixels it goes through.
 *
 * `open` is where nothing does. What may let something through hides the place too, but the edges of what it lies on show
 * under it: those of the page, or of a white margin. So these are the windows once more without all of that, and then with each
 * by itself, because it may be the one that hides something under another one.
 *
 * `outside` is what lies around the box on the sheet, and under none of it either. If something ends right where the thing is
 * cut, in the middle of a pixel, neither of them takes up all of that, and a little of what is hidden comes through.
 */
function windowsOf(box: Box, over: Step[], sheet: Box): { open: Box[]; sheer: Box[][]; outside: Box[] } {
  const shapesOf = (steps: Step[]) => [...hiding(steps)].filter(fillsItsBox);
  const all = shapesOf(over);
  const open = openIn(box, all);
  const outside = all.length > 0 ? openIn(overlap(wider(box, FAR), sheet), [corners(box), ...all]) : [];
  const isSheer = (step: Step) => step.kind === 'paint' && !step.isSolid;
  if (!over.some(isSheer)) return { open, sheer: [], outside };
  const [solid, others] = [shapesOf(over.filter((step) => !isSheer(step))), shapesOf(over.filter(isSheer))];
  const alone = others.length > 1 && others.length <= SEVERAL ? others : [];
  return { open, sheer: [openIn(box, solid), ...alone.map((shape) => openIn(box, [...solid, shape]))], outside };
}

/** Whether it is an upright rectangle, or looks like one, as with round corners. */
function fillsItsBox(shape: Shape): boolean {
  const [left, bottom, right, top] = around(shape);
  return Math.abs(sizeOf(shape)) > 0.9 * (right - left) * (top - bottom);
}

/** Nothing gets so far on the way to the pixels of a page, in points, however few there are of them. */
const FAR = 20;

/** What of these shapes lies beside what can be seen. */
const besides = (shapes: Shape[], seen: Box): Beyond[] =>
  shapes.flatMap((shape) => without(shape, corners(seen), SEAM)).map((shape) => ({ hidden: wider(around(shape), SLACK), seen }));

const wider = ([left, bottom, right, top]: Box, by: number): Box => [left - by, bottom - by, right + by, top + by];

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
    const same = (this.byLength.get(object.contents.length) ?? []).filter((other) => haveSameBytes(object, other));
    return same.flatMap((other) => this.parts.get(other)!.map((part) => ({ ...part, object })));
  }

  private once(object: PDFObject | undefined, find: () => Part[]): Part[] {
    if (!object) return [];
    const parts = this.known.get(object) ?? find();
    this.known.set(object, parts);
    return parts;
  }
}

export const haveSameBytes = (one: PDFRawStream, other: PDFRawStream): boolean =>
  one === other || (one.contents.length === other.contents.length && one.contents.every((byte, index) => byte === other.contents[index]));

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
    if (dict instanceof PDFDict) for (const part of [...LEADS.map((key) => dict.lookup(key)), ...KINDS.flatMap((kind) => valuesOf(dict.lookup(kind)))]) open.push(part);
  }
}
