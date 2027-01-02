import { PDFArray, PDFBool, PDFDict, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFString, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { breathe } from '@jackofsome/kit';
import { integerIn } from '../objects.ts';
import { Describer, HEADS, isTold, ROWS, type Said } from './element.ts';
import { languageIn, numbersIn } from './names.ts';
import type { Went } from './pages.ts';

const name = PDFName.of;
const [STRUCTURE, MARKS, KIDS, PAGE, KIND, TYPE, ELEMENT] = [name('StructTreeRoot'), name('MarkInfo'), name('K'), name('Pg'), name('S'), name('Type'), name('StructElem')];
/** By these a part of a page, or of a drawing, is found, and a note or a picture as a whole. */
const [NUMBER, DRAWING, OBJECT] = [name('MCID'), name('Stm'), name('Obj')];
/** The places in the list of the structure that lead back from a page or a drawing, and from a note or a picture. */
const [MANY, ONE] = [name('StructParents'), name('StructParent')];
const [LINK, TEXT, GROUP, NOTE, ROW] = [name('Link'), name('Span'), name('NonStruct'), name('Note'), name('TR')];
/** What counts in a table even if nothing is in it. */
const CELLS = new Set([ROW, name('TD'), name('TH')]);

/** An element of a document, if something in it comes along. Nothing in here leads back to that document. */
interface Element extends Said {
  above?: Element;
  /** Which of the things in the one above it is. One that is empty is not counted, and has the place of what comes next. */
  at: number;
  /** How many things are in it, and in all that is below it, that are on pages that come along. */
  holds: number;
  /** There is more in it, or was: on pages that stay behind, on some that are gone, or nobody knows where. */
  hasMore: boolean;
  /** Something in it is to be read in place of nothing, and nobody knows on which page. */
  isVague: boolean;
  /** One of the things in it was a note. */
  hadNote: boolean;
  /** The page that it names itself. */
  sheet?: Sheet;
  /** The empty ones in it, by their places. */
  empty?: Map<number, Element[]>;
}

/** Something on a page that an element has: words, or something as a whole. Or an empty element, if that says on which page it is. */
interface Content {
  element: Element;
  at: number;
  /** When it is read. */
  order: number;
  sheet: Sheet;
  /** The number of the words, on the page or in a drawing. */
  number?: number;
  /** That drawing, or a picture. */
  drawing?: PDFRef;
  /** A note, on each copy of its page. */
  notes?: ReadonlyMap<PDFRef, PDFRef>;
}

/** A page of a document, which may be there more than once in the new one. */
interface Sheet {
  source: Source;
  index: number;
  contents: Content[];
}

/** What a document says of all its pages. */
interface Source {
  top?: Element;
  pages: number;
  language: string;
  /** It says that whatever is on its pages is in the structure, if that means something. And that it is not sure that this is right. */
  isMarked: boolean;
  isSuspect: boolean;
  /** The elements that others may call by an id. */
  ids: Map<string, Element>;
}

/** Pages of one document that follow each other in the new one, each of them once, and how they do: page 3 and then 1 and 2, say. */
interface Stretch {
  source: Source;
  pages: Map<Sheet, PDFRef>;
  runs: Sheet[][];
  called: Map<Element, Part>;
}

/** An element in the new document. One of the old document may become several, if its pages are apart now. */
interface Part {
  element: Element;
  stretch: Stretch;
  above?: Part;
  /** These it has as soon as it is sure that there will be a structure. */
  ref?: PDFRef;
  dict?: PDFDict;
  kids: (Part | Content)[];
  holds: number;
  /** All that was in it is in it here. */
  isFull: boolean;
  /** And nothing that is said of it may be about something else. */
  isWhole: boolean;
  /** Of a row in a table: how many there are from it on, as far as none is missing. If all are there, it does not matter. */
  rowsLeft?: number;
  id?: PDFString;
}

/** No document has so many elements. What was made to have more is left without. */
const MOST = 1_000_000;
/** Nor so many places in the lists that lead back to them. Where the numbers go on from page to page, these are mostly gaps. */
const MOST_PLACES = 10 * MOST;
/** How much is done between two looks at the clock. */
const AT_ONCE = 1000;

/**
 * Takes along what screen readers go by: what is a heading, a list or a table, in which order all of it is to be read, and what
 * there is to be seen on a picture. In a PDF that is a tree beside the pages. Its elements lead to parts of the pages by numbers
 * that are written there, and a list leads back.
 *
 * The tree is made anew for the pages of the new document, out of those of all the documents that these are from:
 * - An element comes along if something of it is on one of the pages. Nothing is left of any other, not even how many there were.
 * - If a part of it stays behind, or is somewhere else now, nothing comes along that is about all of it: no description, no text to
 *   be read instead, no title. That would tell what was on the other page.
 * - It is read in the order of the new pages. Where these follow each other as they did, it stays the order of their document,
 *   which may be another one than that of the pages.
 */
export class StructureCopier {
  /** What each page of the new document was. */
  private readonly sheets = new Map<PDFRef, Sheet>();

  constructor(private readonly result: PDFDocument) {}

  /** Reads the structure of a document that pages were copied from. */
  async take(went: Went): Promise<void> {
    // A page is not lost because nobody can make sense of what is said of it.
    const sheets = await sheetsOf(went, this.result.context).catch(() => undefined);
    for (const { from, to } of sheets ? went.pages : []) this.sheets.set(to, sheets!.get(from)!);
  }

  /** Writes the new structure. Once, when all pages are in their places and the document says in which language it is. */
  async finish(): Promise<void> {
    const { context } = this.result;
    const parts = await arrange(this.stretches());
    if (!parts) return;

    const root = context.nextRef();
    const refOf = (part: Part): PDFRef => (part.ref ??= part.above ? context.nextRef() : root);
    const language = languageOf(this.result);
    /** Which elements the numbers on a page and in a drawing lead to, and to which one a note or a picture does. */
    const many = new Map<PDFRef, PDFRef[]>();
    const one = new Map<PDFRef, PDFRef>();
    const ids: [PDFString, PDFRef][] = [];
    const idOf = (part: Part): PDFString => {
      if (!part.id) {
        part.id = PDFString.of(String(ids.length + 1).padStart(7, '0'));
        ids.push([part.id, refOf(part)]);
        part.dict?.set(name('ID'), part.id);
      }
      return part.id;
    };
    const spaces = new Map<string, PDFRef>();
    const spaceOf = (address: string) => had(spaces, address, () => context.register(context.obj({ Type: 'Namespace', NS: PDFString.of(address) })));
    /** Most elements of a document say one of a few things, each for itself. */
    const attributes = new Map<string, PDFRef>();
    const shared = (list: PDFDict) => had(attributes, String(list), () => context.register(list));

    const tops: PDFRef[] = [];
    for (const [index, part] of parts.entries()) {
      if (index % AT_ONCE === 0) await breathe();
      const { element, stretch, kids, isWhole } = part;
      if (!part.above) {
        for (const kid of kids) if (isPart(kid)) tops.push(refOf(kid));
        continue;
      }
      const dict = part.dict = context.obj({ Type: ELEMENT, S: kindOf(part), P: refOf(part.above) });

      const first = kids.find((kid): kid is Content => !isPart(kid) && kid.number !== undefined && !kid.drawing);
      const page = stretch.pages.get((first ?? element).sheet!);
      const entries = kids.flatMap((kid): PDFObject | [] => {
        if (isPart(kid)) return refOf(kid);
        const on = stretch.pages.get(kid.sheet)!;
        if (kid.number === undefined) {
          const object = kid.notes ? kid.notes.get(on) : kid.drawing;
          if (!object) return [];
          if (!one.has(object)) one.set(object, refOf(part));
          return context.obj({ Type: 'OBJR', Pg: on, Obj: object });
        }
        const owner = kid.drawing ?? on;
        // A drawing that is on two copies of a page is there once, and can lead back to one of the elements only.
        had(many, owner, () => [])[kid.number] ??= refOf(part);
        if (owner === page) return PDFNumber.of(kid.number);
        return context.obj({ Type: 'MCR', Pg: on, ...(kid.drawing && { Stm: kid.drawing }), MCID: kid.number });
      });

      if (page) dict.set(PAGE, page);
      if (entries.length > 0) dict.set(KIDS, entries.length === 1 ? entries[0]! : context.obj(entries));
      if (element.space) dict.set(name('NS'), spaceOf(element.space));
      const said = element.attributes.flatMap(({ some, all, rows, heads = [] }) => {
        const list = (isWhole ? all : some).clone(context);
        // Where there is no row there is nothing that it can be held against.
        const rowsLeft = isAll(stretch) ? Infinity : part.above!.rowsLeft;
        if (rows !== undefined && rowsLeft !== undefined) list.set(ROWS, PDFNumber.of(Math.min(rows, rowsLeft)));
        const cells = heads.flatMap((id) => stretch.called.get(stretch.source.ids.get(id)!) ?? []);
        if (cells.length > 0) list.set(HEADS, context.obj(cells.map(idOf)));
        return list.keys().length > 1 ? [shared(list)] : [];
      });
      if (said.length > 0) dict.set(name('A'), said.length === 1 ? said[0]! : context.obj(said));
      // Each document may be in another language. If the new one does not say so, what is from it does.
      const own = element.language || (!part.above.above && stretch.source.language !== language && stretch.source.language);
      if (own) dict.set(name('Lang'), PDFString.of(own));
      if (isWhole) for (const [key, value] of element.words) dict.set(key, value);
      // In a document that is to be fit for everybody each note has to have one.
      if (element.kind === NOTE && element.id !== undefined) idOf(part);
      if (part.id) dict.set(name('ID'), part.id);
      context.assign(refOf(part), dict);
    }
    if (tops.length === 0 || [...many.values()].reduce((sum, { length }) => sum + length, 0) > MOST_PLACES) return;

    const numbers: PDFObject[] = [];
    const lead = (key: PDFName, from: PDFRef, to: PDFObject) => {
      const object = context.lookup(from);
      (object instanceof PDFRawStream ? object.dict : object as PDFDict).set(key, PDFNumber.of(numbers.length / 2));
      numbers.push(PDFNumber.of(numbers.length / 2), to);
    };
    // Where words have no element there is a gap.
    for (const [from, list] of many) lead(MANY, from, context.register(context.obj(Array.from(list, (ref) => ref ?? PDFNull))));
    for (const [from, to] of one) lead(ONE, from, to);
    const { catalog } = this.result;
    context.assign(root, context.obj({
      Type: 'StructTreeRoot', K: tops, ParentTree: context.register(context.obj({ Nums: numbers })), ParentTreeNextKey: numbers.length / 2,
      ...(ids.length > 0 && { IDTree: context.register(context.obj({ Names: ids.flat() })) }), ...(spaces.size > 0 && { Namespaces: [...spaces.values()] }),
    }));
    catalog.set(STRUCTURE, root);

    const sources = this.result.getPages().map(({ ref }) => this.sheets.get(ref)?.source);
    if (sources.every((source) => source?.isMarked)) catalog.set(MARKS, context.obj({ Marked: true, ...(sources.some((source) => source!.isSuspect) && { Suspects: true }) }));
  }

  /** Nothing is to be read on a page without a structure, so it does not come between two others. */
  private stretches(): Stretch[] {
    const stretches: Stretch[] = [];
    for (const { ref } of this.result.getPages()) {
      const sheet = this.sheets.get(ref);
      if (!sheet) continue;
      let stretch = stretches.at(-1);
      // Each copy of a page has elements of its own.
      if (stretch?.source !== sheet.source || stretch.pages.has(sheet)) stretches.push(stretch = { source: sheet.source, pages: new Map(), runs: [], called: new Map() });
      stretch.pages.set(sheet, ref);
      const run = stretch.runs.at(-1);
      if (run && run.at(-1)!.index < sheet.index) run.push(sheet);
      else stretch.runs.push([sheet]);
    }
    return stretches;
  }
}

const isPart = (kid: Part | Content): kid is Part => 'kids' in kid;
/** Nothing of its document is missing there, so nothing can be told that is. */
const isAll = ({ source, pages }: Stretch): boolean => pages.size === source.pages;

/**
 * Puts all that comes along in its order, each thing into its element, and that into the one above it. Those at the top of each
 * stretch stand for the root. Nothing if it would be too much: pages in another order may each need all the elements above them anew.
 */
async function arrange(stretches: Stretch[]): Promise<Part[] | undefined> {
  const parts: Part[] = [];
  const add = (element: Element, stretch: Stretch, above?: Part): Part => {
    const part: Part = { element, stretch, above, kids: [], holds: 0, isFull: true, isWhole: !element.isVague || isAll(stretch) };
    parts.push(part);
    if (above && element.id !== undefined && !stretch.called.has(element)) stretch.called.set(element, part);
    return part;
  };
  let steps = 0;
  for (const stretch of stretches) {
    const top = add(stretch.source.top!, stretch);
    for (const run of stretch.runs) {
      const opened = new Map([[top.element, top]]);
      for (const content of run.flatMap(({ contents }) => contents).sort((one, other) => one.order - other.order)) {
        if (steps++ % AT_ONCE === 0) await breathe();
        const closed: Element[] = [];
        let { element } = content;
        for (; !opened.has(element); element = element.above!) closed.push(element);
        if ((steps += closed.length) > 10 * MOST || parts.length + closed.length > MOST) return undefined;
        let part = opened.get(element)!;
        for (const next of closed.reverse()) {
          // It goes on where the run before has ended.
          const last = part.kids.at(-1);
          let own = last && isPart(last) && last.element === next ? last : undefined;
          if (!own) part.kids.push(own = add(next, stretch, part));
          opened.set(next, own);
          part = own;
        }
        part.holds++;
        // Otherwise it is the element itself that is on this page, and nothing is in it.
        if (content.number !== undefined || content.drawing || content.notes) part.kids.push(content);
      }
    }
  }
  // Each of them comes after the one above it.
  for (const part of [...parts].reverse()) {
    const { element, above } = part;
    part.isFull = part.holds === element.holds && (!element.hasMore || isAll(part.stretch));
    part.isWhole &&= part.isFull;
    if (above) above.holds += part.holds;
  }
  // The list gets longer on the way, by the empty elements, which may have some in them as well.
  for (const part of parts) {
    if (steps++ % AT_ONCE === 0) await breathe();
    part.kids = withEmpty(part, (empty) => add(empty, part.stretch, part));
    if (parts.length > MOST) return undefined;
    countRows(part);
  }
  return parts;
}

/**
 * What is in an element, with what is empty in it. Nobody can say on which page that was. But a table needs all its cells: with one
 * too few in a row, each that comes after it would be read under the wrong heading. So they come along where nothing around them is missing.
 */
function withEmpty({ element: { empty }, kids, stretch, isFull }: Part, make: (empty: Element) => Part): (Part | Content)[] {
  if (!empty) return kids;
  const found: (Part | Content)[] = [];
  const met = new Set<number>();
  const fill = (at: number) => {
    if (!met.has(at)) for (const one of empty.get(at) ?? []) if (isAll(stretch) || CELLS.has(one.kind)) found.push(make(one));
    met.add(at);
  };
  for (const [index, kid] of kids.entries()) {
    const before = kids[index - 1];
    if (isFull || (before && placeOf(before) === placeOf(kid) - 1 && isHere(before) && isHere(kid))) fill(placeOf(kid));
    found.push(kid);
  }
  // Those at the end, and those in front of something of which nobody knows where it is.
  if (isFull) for (const at of empty.keys()) fill(at);
  return found;
}

const placeOf = (kid: Part | Content): number => (isPart(kid) ? kid.element : kid).at;
const isHere = (kid: Part | Content): boolean => !isPart(kid) || kid.isFull;

/** Tells each row of a table that goes on to other pages how many follow it here. A cell that went on to those would tell how many there were. */
function countRows({ isFull, kids }: Part): void {
  let [left, next] = [0, -1];
  for (const kid of [...kids].reverse()) {
    const isEmpty = isPart(kid) && kid.element.holds === 0;
    if (!isEmpty && placeOf(kid) !== next - 1) left = 0;
    if (!isEmpty) next = placeOf(kid);
    if (isPart(kid) && kid.element.kind === ROW) kid.rowsLeft = isFull ? Infinity : ++left;
  }
}

/** A link that leads nowhere any more is plain text. And what only one program can know may tell what was in the rest. */
function kindOf({ element, kids, isWhole }: Part): PDFName {
  if (element.kind === LINK && element.hadNote && !kids.some((kid) => !isPart(kid) && kid.notes)) return TEXT;
  return element.isKnown || isWhole ? element.kind : GROUP;
}

const languageOf = ({ catalog }: PDFDocument): string => languageIn(catalog.lookup(name('Lang'))).filter(Boolean).join('-');

/** What a map has for this, or what is made for it now. */
function had<Key, Value>(map: Map<Key, Value>, key: Key, make: () => Value): Value {
  let value = map.get(key);
  if (value === undefined) map.set(key, value = make());
  return value;
}

// -------------------------------------------------------------------- reading

/** An element as it is found in its document. */
interface Found extends Pick<Element, 'at' | 'holds' | 'hasMore' | 'isVague' | 'hadNote'> {
  dict: PDFDict;
  above?: Found;
  order: number;
  /** The page that it names, and the one that it is on if it names none. */
  named?: PDFObject;
  page?: PDFObject;
  kids: (Found | Held | undefined)[];
  element?: Element;
}

/** Something that an element says is in it. Two may say so of the same thing. */
interface Held extends Omit<Content, 'element'> {
  by: Found;
  /** What it is a part of: the page, the drawing, the note. And the element that the list of the structure leads to from there. */
  from?: PDFObject;
  to?: PDFObject;
  /** Only an element further up says on which page it is. */
  isGuessed?: boolean;
  isOther?: boolean;
}

const isElement = (object: Found | Held): object is Found => 'dict' in object;
/** The page that something names. If that is gone, it is still another one than any that is there. */
const pageIn = (dict: PDFDict): PDFObject | undefined => (dict.has(PAGE) ? dict.lookup(PAGE) ?? PDFNull : undefined);
/** Nothing is in it, and nothing was. */
const isEmpty = ({ holds, hasMore }: Found): boolean => holds === 0 && !hasMore;

/** What the structure of a document says of the pages that came along, or nothing if it has none. */
async function sheetsOf({ doc, copier, pages }: Went, to: PDFContext): Promise<Map<PDFObject, Sheet> | undefined> {
  const { catalog, context } = doc;
  const root = catalog.lookup(STRUCTURE);
  if (!(root instanceof PDFDict)) return undefined;
  const indexes = new Map<PDFObject, number>(doc.getPages().map(({ node }, index) => [node, index]));
  const marks = catalog.lookup(MARKS);
  const says = (key: string) => marks instanceof PDFDict && marks.lookup(name(key)) === PDFBool.True;
  const source: Source = { pages: indexes.size, language: languageOf(doc), isMarked: says('Marked'), isSuspect: says('Suspects'), ids: new Map() };
  const sheets = new Map<PDFObject, Sheet>();
  const notes = new Map<PDFObject | undefined, { sheet: Sheet; copies: Map<PDFRef, PDFRef> }>();
  for (const page of pages) {
    const sheet = had(sheets, page.from, () => ({ source, index: indexes.get(page.from)!, contents: [] }));
    for (const [note, copy] of page.notes) had(notes, note, () => ({ sheet, copies: new Map() })).copies.set(page.to, copy);
  }

  /** What the pages, the drawings and the notes lead back to. */
  const numbers = new Map(numbersIn(root.lookup(name('ParentTree'))));
  const backFrom = (owner: PDFDict, key: PDFName) => numbers.get(integerIn(owner.lookup(key)) ?? -1);
  const elementFor = (owner: PDFDict, number: number) => {
    const list = backFrom(owner, MANY);
    return list instanceof PDFArray ? list.lookup(number) : undefined;
  };
  /** What an element has on a page that came along. */
  const heldBy = (by: Found, kid: PDFObject, order: number): Held | undefined => {
    const dict = kid instanceof PDFDict ? kid : undefined;
    const named = (dict && pageIn(dict)) ?? by.named;
    const page = named ?? by.page;
    const sheet = page && sheets.get(page);
    const entry = dict?.get(dict.has(OBJECT) ? OBJECT : DRAWING);
    const object = context.lookup(entry);
    const own = { by, at: 0, order, isGuessed: !named };
    const note = notes.get(object);
    if (dict?.has(OBJECT) && note) return { ...own, isGuessed: false, sheet: note.sheet, notes: note.copies, from: object, to: backFrom(object as PDFDict, ONE) };
    if (!sheet) return undefined;
    // The same drawing may be on a page that stays behind. If it is on none of these, there is no copy of it.
    const drawing = entry instanceof PDFRef && object instanceof PDFRawStream ? copier.copyOf(entry) : undefined;
    if (dict?.has(OBJECT)) return drawing && { ...own, sheet, drawing, from: object, to: backFrom((object as PDFRawStream).dict, ONE) };
    const number = integerIn(dict ? dict.lookup(NUMBER) : kid) ?? -1;
    if (number < 0 || number > MOST || (entry && !drawing)) return undefined;
    return { ...own, sheet, number, drawing, from: object ?? page, to: elementFor(drawing ? (object as PDFRawStream).dict : page as PDFDict, number) };
  };

  // All of it, in the order in which it is read. Each element is taken once, where it is met first, wherever it says itself that it belongs.
  const top: Found = { dict: root, order: 0, kids: [], at: 0, holds: 0, hasMore: false, isVague: false, hadNote: false };
  const met = new Map<PDFObject | undefined, Found | undefined>([[root, top]]);
  const found = [top];
  const held: Held[] = [];
  const open: [kid: PDFObject | undefined, above: Found][] = [[root.get(KIDS), top]];
  for (let order = 1; open.length > 0; order++) {
    if (order % AT_ONCE === 0) await breathe();
    const [entry, above] = open.pop()!;
    const object = context.lookup(entry);
    if (object instanceof PDFArray && !met.has(object)) {
      met.set(object, undefined);
      for (let index = object.size() - 1; index >= 0; index--) open.push([object.get(index), above]);
      continue;
    }
    let kid: Found | Held | undefined;
    if (object instanceof PDFDict && (object.lookup(TYPE) === ELEMENT || (object.has(KIND) && !object.has(NUMBER) && !object.has(OBJECT)))) {
      if (!met.has(object)) {
        const named = pageIn(object);
        kid = { dict: object, above, order, named, page: named ?? above.page, kids: [], at: 0, holds: 0, hasMore: false, isVague: false, hadNote: false };
        met.set(object, kid);
        found.push(kid);
        if (object.has(KIDS)) open.push([object.get(KIDS), kid]);
      }
    } else if (object && above !== top) {
      if (object instanceof PDFDict && object.has(OBJECT)) above.hadNote = true;
      kid = heldBy(above, object, order);
      if (kid) held.push(kid);
    }
    above.kids.push(kid);
    if (!kid) above.hasMore = true;
  }
  if (found.length === 1) return undefined;

  // If two have the same, it belongs to the one that it leads back to, and otherwise to the first. Where it leads back to one that does
  // not have it, a program has mixed up that list, or the pages: then what this one is about may be something that stays behind.
  const owners = new Map<PDFObject | undefined, Map<number, Found>>();
  for (const isSure of [true, false]) {
    for (const one of held) {
      const { by, from, number = -1 } = one;
      const leads = met.get(one.to);
      if ((leads === by) !== isSure) continue;
      const numbered = had(owners, from, () => new Map<number, Found>());
      const owner = numbered.get(number);
      one.isOther = owner !== undefined || (!isSure && one.isGuessed);
      if (!isSure && owner !== by && (one.isOther || leads)) by.hasMore = true;
      if (one.isOther) continue;
      numbered.set(number, by);
      by.holds++;
    }
  }
  // A note may lead to an element that does not name it, or names one that is gone. If that says nothing else of where it is, it may be
  // about more than this note.
  for (const [note, { sheet, copies }] of notes) {
    const by = owners.has(note) ? undefined : met.get(backFrom(note as PDFDict, ONE));
    if (!by || by === top) continue;
    if (isEmpty(by)) by.hasMore = true;
    const one: Held = { by, at: 0, order: by.order + 0.5, sheet, notes: copies };
    held.push(one);
    by.kids.push(one);
    by.holds++;
  }
  // Each of them comes after the one above it.
  for (const one of [...found].reverse()) {
    if (isEmpty(one) && one.named) {
      const sheet = sheets.get(one.named);
      if (sheet) held.push({ by: one, at: 0, order: one.order, sheet });
      if (sheet) one.holds = 1;
      else one.hasMore = true;
    }
    if (isEmpty(one) && isTold(one.dict)) one.isVague = true;
    const { above } = one;
    if (!above) continue;
    above.holds += one.holds;
    above.hasMore ||= one.hasMore;
    above.isVague ||= one.isVague;
  }

  const describer = new Describer(root, copier, to, Boolean(context.trailerInfo.Encrypt));
  for (const [index, one] of found.entries()) {
    if (index % AT_ONCE === 0) await breathe();
    const { dict, at, holds, hasMore, isVague, hadNote, named } = one;
    const above = one.above?.element;
    if (one !== top && !(above && (holds > 0 || isEmpty(one)))) continue;
    const element: Element = { ...describer.describe(dict), above, at, holds, hasMore, isVague, hadNote, sheet: named && sheets.get(named) };
    one.element = element;
    if (element.id !== undefined && !source.ids.has(element.id)) source.ids.set(element.id, element);
    if (isEmpty(one) && above) had(above.empty ??= new Map<number, Element[]>(), at, () => []).push(element);
    let place = 0;
    for (const kid of one.kids) {
      if (kid) kid.at = place;
      if (!kid || !isElement(kid) || !isEmpty(kid)) place++;
    }
  }
  source.top = top.element;
  for (const { by, at, order, sheet, number, drawing, notes, isOther } of held) {
    if (!isOther) sheet.contents.push({ element: by.element!, at, order, sheet, number, drawing, notes });
  }
  return sheets;
}
