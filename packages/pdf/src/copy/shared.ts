import { PDFDict, PDFName, PDFRawStream, type PDFDocument, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, joined, unpacked } from '../content.ts';
import { blank } from './blank.ts';
import { haveSameBytes, streamsBelow } from './carriers.ts';
import { contentsOf, drawnOn, inside, isHidden, isPicture, lookOf, notesOf, paints, resourcesOf, shownWith, type Drawn } from './drawn.ts';
import { nameParents } from './forms.ts';
import { at, corners, inverse, isEmpty, isNothing, partIn, SAME, sizeOf, without, type Box, type Shape } from './geometry.ts';
import { allLooksOf, UsedResources, valuesOf, withParents, type Asked } from './resources.ts';

const name = PDFName.of;

/**
 * Takes out of the pages to keep (zero-based) what only the other pages of the document show, before they are copied. Nothing
 * that can be seen on them changes. Returns the ones that carry something of the others all the same.
 *
 * What several pages draw is in the file once, and each of them may show another part of it. A web page is often saved as one
 * tall picture that moves up from page to page, and a double page is cut in two by showing one half of it on each. Whoever
 * keeps one of those pages keeps the whole picture. So what none of the kept pages shows of it is blanked.
 *
 * Not every kind of picture can be blanked, and neither can the texts and lines of a drawing or a content that pages share. Nor
 * is anything blanked that a kept page also has where nobody sees it now: in a hidden note, under the pointer, in a letter.
 */
export async function leaveBehind(doc: PDFDocument, kept: number[], signal?: AbortSignal): Promise<number[]> {
  const pages = doc.getPages().map(({ node }) => node);
  // The file may list one page in several places.
  const staying = new Set(kept.flatMap((index) => pages[index] ?? []));
  const leaving = new Set(pages.filter((page) => !staying.has(page)));
  if (leaving.size === 0) return [];

  nameParents(doc);
  const form = doc.catalog.lookup(name('AcroForm'));
  const reader = new Reader([...staying], [...leaving], form instanceof PDFDict ? form : undefined);
  const carrying = new Set<PDFPageLeaf>();
  for (const { stay, leave } of reader.shared) {
    signal?.throwIfAborted();
    // As with a letterhead or a logo. Then the other pages do not have to be read.
    const [seen, isWhole] = until(reader.placesOf(stay, 'stay'), isAll);
    if (isWhole) continue;
    // How a note of its own looks in any state is no secret of another page: a box may be ticked there, and here not.
    const isOwn = ({ drawn }: Place) => drawn !== undefined && !drawn.within;
    const [unseen, isOwnLook] = until(reader.unseenOf(stay, 'stay'), (place) => isOwn(place) && isAll(place));
    if (isOwnLook || seen.length + unseen.length === 0) continue;
    const isMore = showsMore(reader.placesOf(leave, 'leave'), shapesOf([...seen, ...unseen.filter(isOwn)]))
      || (!unseen.some(isAll) && showsMore(reader.unseenOf(leave, 'leave'), shapesOf([...seen, ...unseen])));
    if (!isMore) continue;

    for (const object of stay) {
      const here = seen.filter(({ drawn }) => !drawn || drawn.object === object);
      const elsewhere = [...reader.unseenOf([object], 'stay')];
      if (here.length + elsewhere.length === 0) continue;
      const isCertain = elsewhere.length === 0 && here.every((place) => reader.isPlain(place));
      if (isPicture(object) && isCertain && (await blank(object, [...shapesOf(here).values()], signal))) continue;
      for (const { page } of [...here, ...elsewhere]) carrying.add(page);
    }
  }
  return kept.filter((index) => carrying.has(pages[index]!));
}

/** These places, up to the first one that is enough, and whether there is such a one. */
function until(places: Iterable<Place>, isEnough: (place: Place) => boolean): [Place[], boolean] {
  const met: Place[] = [];
  for (const place of places) {
    met.push(place);
    if (isEnough(place)) return [met, true];
  }
  return [met, false];
}

const isAll = ({ drawn }: Place): boolean => drawn !== undefined && showsAll(drawn);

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
  pages: PDFPageLeaf[];
  unread: Set<PDFPageLeaf>;
  /** Those that cannot be read. */
  broken: PDFPageLeaf[];
  places: Map<PDFRawStream, Place[]>;
}

/** What there is of it in some drawings, and all that was met on the way, whether it is of any use or not. */
interface Found {
  drawn: Drawn[];
  met: Set<PDFRawStream>;
}

/** No program puts as many drawings into one another. */
const DEEPEST = 200;
/** With more on it than this, a page is no document any more. */
const MOST = 20_000;
const EVERYWHERE: Box = [-1e9, -1e9, 1e9, 1e9];
const CHAR_PROCS = name('CharProcs');

/** Finds out what the pages on both sides have, and where they draw it. */
class Reader {
  readonly shared: Shared[];
  /** All of that. */
  private readonly wanted: ReadonlySet<PDFRawStream>;
  private readonly sides: Record<keyof Shared, Side>;
  private readonly used: UsedResources;

  /** `form` is that of the document. */
  constructor(staying: PDFPageLeaf[], leaving: PDFPageLeaf[], private readonly form: PDFDict | undefined) {
    this.used = new UsedResources(form);
    const streamsOf = (pages: PDFPageLeaf[]) => new Set([...new Set(pages.flatMap((page) => [...this.reach(page), this.reachUnseen(page)]))].flatMap((streams) => [...streams]));
    this.shared = sharedBy(streamsOf(staying), streamsOf(leaving));
    this.wanted = new Set(this.shared.flatMap(({ stay, leave }) => [...stay, ...leave]));
    const sideOf = (pages: PDFPageLeaf[]): Side => ({ pages, unread: new Set(pages), broken: [], places: new Map() });
    this.sides = { stay: sideOf(staying), leave: sideOf(leaving) };
  }

  /** Where the pages on a side draw any of these. They are read one after another, and only as long as somebody asks for more. */
  * placesOf(objects: PDFRawStream[], which: keyof Shared): Generator<Place> {
    const { unread, broken, places } = this.sides[which];
    const has = (page: PDFPageLeaf) => this.reach(page).some((streams) => hasAny(streams, objects));
    for (const object of objects) yield* places.get(object) ?? [];
    for (const page of broken) if (has(page)) yield { page };
    for (const page of unread) {
      if (!has(page)) continue;
      unread.delete(page);
      const found = this.read(page)?.drawn;
      if (!found) broken.push(page);
      for (const drawn of found ?? []) {
        const known = places.get(drawn.object);
        if (known) known.push({ page, drawn });
        else places.set(drawn.object, [{ page, drawn }]);
      }
      for (const drawn of found ?? [undefined]) if (!drawn || objects.includes(drawn.object)) yield { page, drawn };
    }
  }

  /** Where the pages on a side have any of these, but not for everybody to see now. */
  * unseenOf(objects: PDFRawStream[], which: keyof Shared): Generator<Place> {
    for (const page of this.sides[which].pages) {
      if (![...this.reach(page), this.reachUnseen(page)].some((streams) => hasAny(streams, objects))) continue;
      for (const object of objects) yield* this.unseenOn(page).get(object) ?? [];
    }
  }

  private readonly unseenOn = once((page: PDFPageLeaf) => {
    const { objects } = this.used.on(page, notesOf(page));
    const [seen, unseen] = [this.read(page), this.readUnseen(page, objects)];
    const places = new Map<PDFRawStream, Place[]>();
    const add = (object: PDFRawStream, drawn?: Drawn) => places.set(object, [...(places.get(object) ?? []), { page, drawn }]);
    for (const drawn of unseen?.drawn ?? []) add(drawn.object, drawn);
    // All that a page asks for comes along with it, also if nobody can say where that would be. If that goes for any of its looks,
    // it goes for all that the page has: what is to be seen on it may be there once more.
    const lists = [resourcesOf(page), this.form?.lookup(name('DR'))].filter((list) => list instanceof PDFDict);
    for (const object of objects) {
      if (!(object instanceof PDFRawStream) || (unseen && [seen, unseen].some((found) => found?.met.has(object)))) continue;
      for (const one of [object, ...this.wantedIn({ object, lists })]) if (this.wanted.has(one)) add(one);
    }
    return places;
  });

  /** The same for a page: hidden notes and those for paper, notes under the pointer, pressed or in another state, icons, and the letters that are small drawings. */
  private readUnseen(page: PDFPageLeaf, objects: ReadonlySet<PDFObject>): Found | undefined {
    const looks = notesOf(page).flatMap((note) => {
      const shown = isHidden(note) ? undefined : lookOf(note);
      return allLooksOf(note).flatMap((look) => (look instanceof PDFRawStream && look !== shown ? shownWith(page, note, look) ?? [] : []));
    });
    const list = resourcesOf(page);
    const alone = [...objects].flatMap((object): Drawn[] => {
      if (!(object instanceof PDFDict)) return [];
      const lists = [object.lookup(name('Resources')), list].filter((one) => one instanceof PDFDict);
      // Each by itself, as if there was nothing around it: a font comes along with all its letters, whichever of them a page has.
      // And what a change of colour is made see-through with counts only for some readers.
      const drawings = [...valuesOf(object.lookup(CHAR_PROCS)), maskIn(object.lookup(name('ExtGState')))].filter((one) => one instanceof PDFRawStream);
      if (drawings.length === 0 || ![...lists, ...drawings].some((one) => hasAny(this.below(one), this.wanted))) return [];
      return drawings.map((object) => ({ object, kind: 'drawing', matrix: SAME, box: EVERYWHERE, limits: [], how: [], lists, at: 0 }));
    });
    const found = this.find(() => (alone.some(({ object }) => this.wordsIn(object).hasOddNumber) ? undefined : [looks, ...alone.map(inside)]));
    for (const { object } of alone) found?.met.add(object);
    return found;
  }

  /** What a page shows of it. */
  private readonly read = once((page: PDFPageLeaf) => this.find(() => (this.wordsOn(page).hasOddNumber ? undefined : [drawnOn(page)])));

  /** Where there is anything in these drawings of what both sides have. Undefined if they cannot be read, or nobody can say for sure where things are in them. */
  private find(begin: () => Iterable<Drawn>[] | undefined): Found | undefined {
    const found: Found = { drawn: [], met: new Set() };
    /** What can be seen whole. That it is there once more, or a part of it, changes nothing. */
    const whole = new Set<PDFRawStream>();
    try {
      const open = begin();
      for (const drawings of open ?? []) {
        for (const drawn of drawings) {
          const { object, kind } = drawn;
          found.met.add(object);
          // A pattern itself is some small thing again and again. Only the pictures in it count.
          if (this.wanted.has(object) && !whole.has(object) && kind !== 'pattern') {
            found.drawn.push(drawn);
            if (showsAll(drawn)) whole.add(object);
          }
          if ((kind === 'drawing' || kind === 'pattern') && this.wantedIn(drawn).some((other) => !whole.has(other))) {
            if (this.wordsIn(object).hasOddNumber || isEndless(drawn)) return undefined;
            open!.push(inside(drawn));
          }
          if (found.drawn.length + open!.length > MOST) return undefined;
        }
      }
      return open && found;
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

  private readonly below = once((object: PDFObject | undefined): ReadonlySet<PDFRawStream> => new Set(streamsBelow(object)));
  /** All that a page may draw as it is now: whatever is in its list, whether it asks for that or not, its own content and its notes. */
  private readonly reach = once((page: PDFPageLeaf) => [resourcesOf(page), ...contentsOf(page), ...notesOf(page).map(lookOf)].map(this.below));
  /** And what else may be in its notes: all their looks, and the letters for its fields. */
  private readonly reachUnseen = once((page: PDFPageLeaf): ReadonlySet<PDFRawStream> => {
    const notes = notesOf(page);
    const owners = notes.length > 0 ? [...notes.flatMap(allLooksOf), ...notes.flatMap(withParents), this.form] : [];
    return new Set(owners.flatMap((owner) => [...this.below(owner)]));
  });
  /** What may be in a drawing: whatever is in its own list, and from the lists around it what that one lacks of all that is asked for. */
  private wantedIn({ object, lists }: Pick<Drawn, 'object' | 'lists'>): PDFRawStream[] {
    const own = object.dict.lookup(name('Resources'));
    const lacking = this.used.askedIn(object)?.filter((asked) => !entryIn(own, asked));
    const around = lacking ? lacking.flatMap((asked) => lists.map((list) => entryIn(list, asked))) : lists;
    return [object, ...around].flatMap(this.wantedBelow).filter((other) => other !== object);
  }
  private readonly wantedBelow = once((owner: PDFObject | undefined) => [...this.below(owner)].filter((other) => this.wanted.has(other)));
  private readonly wordsOn = once((page: PDFPageLeaf) => wordsOf(joined(contentsOf(page).map((part) => unpacked(part)))));
  private readonly wordsIn = once((object: PDFRawStream) => wordsOf(unpacked(object)));
}

/** What is called like this in a list of resources. */
function entryIn(list: PDFObject | undefined, [kind, one]: Asked[number]): PDFObject | undefined {
  const entries = list instanceof PDFDict ? list.lookup(kind) : undefined;
  return entries instanceof PDFDict ? entries.lookup(one) : undefined;
}

/** What a setting makes everything see-through with that is drawn in it. */
function maskIn(setting: PDFObject | undefined): PDFObject | undefined {
  const mask = setting instanceof PDFDict ? setting.lookup(name('SMask')) : undefined;
  return mask instanceof PDFDict ? mask.lookup(name('G')) : undefined;
}

/** Whether it is inside itself, as in a damaged file, or too deep inside of others. Going on would take more memory with every step. */
function isEndless({ object, within }: Drawn): boolean {
  let depth = 0;
  for (let around = within; around; around = around.within) if (around.object === object || ++depth > DEEPEST) return true;
  return false;
}

function hasAny(streams: ReadonlySet<PDFRawStream>, wanted: Iterable<PDFRawStream>): boolean {
  for (const one of wanted) if (streams.has(one)) return true;
  return false;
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
    let same = alike.find(({ stay, leave }) => haveSameBytes(stream, (stay[0] ?? leave[0])!));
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
  return edges ? partIn(shape, edges) : shape;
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
