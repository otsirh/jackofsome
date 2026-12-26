import type { PDFDocument, PDFObject, PDFPageLeaf, PDFRawStream } from '@cantoo/pdf-lib';
import { Commands, joined, unpacked } from '../content.ts';
import { blank } from './blank.ts';
import { streamsBelow } from './carriers.ts';
import { contentsOf, drawnOn, inside, isHidden, isPicture, lookOf, notesOf, paints, resourcesOf, type Drawn } from './drawn.ts';
import { at, corners, cut, inverse, isEmpty, isNothing, sizeOf, without, type Point, type Shape } from './geometry.ts';
import { allLooksOf } from './resources.ts';

/**
 * Takes out of the pages to keep (zero-based) what only the other pages of the document show, before they are copied. Nothing
 * that can be seen on them changes. Returns the ones that carry something of the others all the same.
 *
 * What several pages draw is in the file once, and each of them may show another part of it. A web page is often saved as one
 * tall picture that moves up from page to page, and a double page is cut in two by showing one half of it on each. Whoever
 * keeps one of those pages keeps the whole picture. So what none of the kept pages shows of it is blanked.
 *
 * Not every kind of picture can be blanked, and neither can the texts and lines of a drawing or a content that pages share.
 */
export async function leaveBehind(doc: PDFDocument, kept: number[], signal?: AbortSignal): Promise<number[]> {
  const pages = doc.getPages().map(({ node }) => node);
  // The file may list one page in several places.
  const staying = new Set(kept.flatMap((index) => pages[index] ?? []));
  const leaving = new Set(pages.filter((page) => !staying.has(page)));
  if (leaving.size === 0) return [];

  const reader = new Reader([...staying], [...leaving]);
  const carrying = new Set<PDFPageLeaf>();
  for (const { stay, leave } of reader.shared) {
    signal?.throwIfAborted();
    const places: Place[] = [];
    let isWhole = false;
    for (const place of reader.placesOf(stay, 'stay')) {
      places.push(place);
      // As with a letterhead or a logo. Then the other pages do not have to be read.
      isWhole = place.drawn !== undefined && showsAll(place.drawn);
      if (isWhole) break;
    }
    if (isWhole || places.length === 0 || !showsMore(reader.placesOf(leave, 'leave'), shapesOf(places))) continue;

    for (const object of stay) {
      const own = places.filter(({ drawn }) => !drawn || drawn.object === object);
      if (own.length === 0) continue;
      const isCertain = own.every((place) => reader.isPlain(place)) && !reader.isInOtherLook(object);
      if (isPicture(object) && isCertain && (await blank(object, [...shapesOf(own).values()], signal))) continue;
      for (const { page } of own) carrying.add(page);
    }
  }
  return kept.filter((index) => carrying.has(pages[index]!));
}

/** The same picture, drawing or content on both sides, or several with the same bytes: a program may have saved one for every page that draws it. */
interface Shared {
  stay: PDFRawStream[];
  leave: PDFRawStream[];
}

interface Place {
  page: PDFPageLeaf;
  /** Undefined if the page cannot be read. Then it may be anywhere on it. */
  drawn?: Drawn;
}

/** The pages to keep or the ones to leave out, and where they draw what both have, as far as they have been read. */
interface Side {
  unread: Set<PDFPageLeaf>;
  /** Those that cannot be read. */
  broken: PDFPageLeaf[];
  places: Map<PDFRawStream, Place[]>;
}

/** With more on it than this, a page is no document any more, or it draws itself without end. */
const MOST = 20_000;

/** Finds out what the pages on both sides have, and where they draw it. */
class Reader {
  readonly shared: Shared[];
  /** All of that. */
  private readonly wanted: ReadonlySet<PDFRawStream>;
  private readonly sides: Record<keyof Shared, Side>;

  constructor(private readonly staying: PDFPageLeaf[], leaving: PDFPageLeaf[]) {
    const streamsOf = (pages: PDFPageLeaf[]) => new Set([...new Set(pages.flatMap(this.reach))].flatMap((streams) => [...streams]));
    this.shared = sharedBy(streamsOf(staying), streamsOf(leaving));
    this.wanted = new Set(this.shared.flatMap(({ stay, leave }) => [...stay, ...leave]));
    const sideOf = (pages: PDFPageLeaf[]): Side => ({ unread: new Set(pages), broken: [], places: new Map() });
    this.sides = { stay: sideOf(staying), leave: sideOf(leaving) };
  }

  /** Where the pages on a side draw any of these. They are read one after another, and only as long as somebody asks for more. */
  * placesOf(objects: PDFRawStream[], which: keyof Shared): Generator<Place> {
    const { unread, broken, places } = this.sides[which];
    const has = (page: PDFPageLeaf) => this.reach(page).some((streams) => objects.some((object) => streams.has(object)));
    for (const object of objects) yield* places.get(object) ?? [];
    for (const page of broken) if (has(page)) yield { page };
    for (const page of unread) {
      if (!has(page)) continue;
      unread.delete(page);
      const found = this.read(page);
      if (!found) broken.push(page);
      for (const drawn of found ?? []) {
        const known = places.get(drawn.object);
        if (known) known.push({ page, drawn });
        else places.set(drawn.object, [{ page, drawn }]);
      }
      for (const drawn of found ?? [undefined]) if (!drawn || objects.includes(drawn.object)) yield { page, drawn };
    }
  }

  /** Where a page draws anything of what both sides have. Undefined if it cannot be read, or nobody can say for sure where things are on it. */
  private read(page: PDFPageLeaf): Drawn[] | undefined {
    const found: Drawn[] = [];
    /** What can be seen whole. That it is there once more, or a part of it, changes nothing. */
    const whole = new Set<PDFRawStream>();
    try {
      if (this.wordsOn(page).hasOddNumber) return undefined;
      const open = [drawnOn(page)];
      for (const drawings of open) {
        for (const drawn of drawings) {
          const { object, kind } = drawn;
          // A pattern itself is some small thing again and again. Only the pictures in it count.
          if (this.wanted.has(object) && !whole.has(object) && kind !== 'pattern') {
            found.push(drawn);
            if (showsAll(drawn)) whole.add(object);
          }
          if ((kind === 'drawing' || kind === 'pattern') && this.wantedIn(object).some((other) => !whole.has(other))) {
            if (this.wordsIn(object).hasOddNumber) return undefined;
            open.push(inside(drawn));
          }
          if (found.length + open.length > MOST) return undefined;
        }
      }
      return found;
    } catch {
      return undefined;
    }
  }

  /** Whether all readers draw it in the same place. */
  isPlain({ page, drawn }: Place): boolean {
    if (!drawn || this.wordsOn(page).hasOdd) return false;
    for (let around = drawn.within; around; around = around.within) if (this.wordsIn(around.object).hasOdd) return false;
    return true;
  }

  /** Whether a page to keep has it in a look of a note that is not to be seen there now, but under the pointer or on paper. */
  isInOtherLook(object: PDFRawStream): boolean {
    return this.staying.some((page) => notesOf(page).some((note) => {
      const shown = isHidden(note) ? undefined : lookOf(note);
      return allLooksOf(note).some((look) => look !== shown && this.below(look).has(object));
    }));
  }

  private readonly below = once((object: PDFObject | undefined): ReadonlySet<PDFRawStream> => new Set(streamsBelow(object)));
  /** All that a page may draw: whatever is in its list, whether it asks for that or not, its own content and its notes. */
  private readonly reach = once((page: PDFPageLeaf) => [resourcesOf(page), ...contentsOf(page), ...notesOf(page).map(lookOf)].map(this.below));
  private readonly wantedIn = once((object: PDFRawStream) => [...this.below(object)].filter((other) => other !== object && this.wanted.has(other)));
  private readonly wordsOn = once((page: PDFPageLeaf) => wordsOf(joined(contentsOf(page).map((part) => unpacked(part)))));
  private readonly wordsIn = once((object: PDFRawStream) => wordsOf(unpacked(object)));
}

/** Finds out something about each thing that it is asked about, and once. */
function once<Key, Value>(find: (key: Key) => Value): (key: Key) => Value {
  const known = new Map<Key, Value>();
  return (key) => {
    if (!known.has(key)) known.set(key, find(key));
    return known.get(key) as Value;
  };
}

/** What there is on both sides and says something by itself. Many programs put the same q and Q around the content of every page. */
function sharedBy(staying: Iterable<PDFRawStream>, leaving: Iterable<PDFRawStream>): Shared[] {
  const groups = new Map<string, Shared[]>();
  const add = (stream: PDFRawStream, side: keyof Shared) => {
    const key = glance(stream);
    const alike = groups.get(key) ?? [];
    let same = alike.find(({ stay, leave }) => haveSameBytes(stream, [...stay, ...leave][0]!));
    if (!same) groups.set(key, [...alike, same = { stay: [], leave: [] }]);
    same[side].push(stream);
  };
  for (const stream of staying) add(stream, 'stay');
  for (const stream of leaving) add(stream, 'leave');
  return [...groups.values()].flat().filter(({ stay: [first], leave }) => first && leave.length > 0 && (isPicture(first) || paints(first)));
}

/** Enough of the bytes to tell most streams apart, from all over them: scans may all begin with the same white edge. */
const glance = ({ contents }: PDFRawStream): string =>
  `${contents.length} ${Array.from({ length: 100 }, (_, index) => contents[Math.floor((index * contents.length) / 100)])}`;

const haveSameBytes = (one: PDFRawStream, other: PDFRawStream): boolean =>
  one === other || (one.contents.length === other.contents.length && one.contents.every((byte, index) => byte === other.contents[index]));

/**
 * Whether there are words in a content that not all readers know. Often one of them is two that have no space between, or a
 * number such as 1e-5. Readers make different things of that, and may draw what comes after it in different places.
 */
function wordsOf(content: Uint8Array): Pick<Commands, 'hasOdd' | 'hasOddNumber'> {
  const commands = new Commands(content);
  while (commands.next());
  return { hasOdd: commands.hasOdd, hasOddNumber: commands.hasOddNumber };
}

/** What can be seen of it at most, in its own measures. Nothing, if it is beside the page or flat as a line. */
function shapeOf({ matrix, box, edges }: Drawn): Shape {
  const back = inverse(matrix);
  if (!back || isEmpty(box)) return [];
  const shape = corners(box).map((corner) => at(corner, back));
  if (!edges) return shape;
  const [left, bottom, right, top] = edges;
  return [([x]: Point) => x - left, ([x]: Point) => right - x, ([, y]: Point) => y - bottom, ([, y]: Point) => top - y].reduce(cut, shape);
}

/** The same for all of these places, each shape once: a thousand pages may show the same part. */
const shapesOf = (places: Place[]): Map<string, Shape> =>
  new Map(places.flatMap(({ drawn }) => (drawn ? [shapeOf(drawn)] : [])).map((shape) => [String(shape), shape]));

/** Whether all of it can be seen there. What is cut off by a little is not all. */
const showsAll = (drawn: Drawn): boolean => drawn.edges !== undefined && Math.abs(sizeOf(shapeOf(drawn))) > (1 - 1e-6) * sizeOf(corners(drawn.edges));

/** The edge of a page or a picture is seldom where it should be to the last point. Nothing can be read in what is as narrow as this. */
const SLACK = 1;

/** Whether more of it can be seen in one of these places than in all of these shapes together. */
function showsMore(places: Iterable<Place>, shown: ReadonlyMap<string, Shape>): boolean {
  const met = new Set(shown.keys());
  for (const { drawn } of places) {
    // Nobody knows what a page shows that cannot be read. It may be all of it.
    if (!drawn) return true;
    const shape = shapeOf(drawn);
    if (met.has(String(shape))) continue;
    met.add(String(shape));
    const onPage = (one: Shape) => one.map((corner) => at(corner, drawn.matrix));
    let left = [onPage(shape)].filter((one) => !isNothing(one));
    for (const other of shown.values()) left = left.flatMap((one) => without(one, onPage(other), SLACK));
    if (left.length > 0) return true;
  }
  return false;
}
