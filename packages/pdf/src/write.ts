import {
  concatTransformationMatrix, CustomFontEmbedder, PDFArray, PDFCrossRefSection, PDFCrossRefStream, PDFDict, PDFDocument, PDFHeader, PDFInvalidObject, PDFName,
  PDFNull, PDFNumber, PDFPage, PDFPageLeaf, PDFPageTree, PDFParser, PDFRef, PDFStream, PDFStreamWriter, PDFWriter, waitForTick, type PDFContext,
  type PDFObject, type PDFRawStream, type SaveOptions,
} from '@cantoo/pdf-lib';
import { asText } from './bytes.ts';
import { keysFrom, Locked, type Keys } from './lock.ts';
import { noteMoved } from './moved.ts';
import { namedIn, setNumbers } from './numbers.ts';
import { mendEntries, mendPages, type PageRef } from './page-tree.ts';
import { InBrotli, Places } from './places.ts';
import { repacker, type Repack } from './repack.ts';
import { dropVoid } from './signatures.ts';

export { refIn } from './moved.ts';

/** How a file is read. */
export interface Reading {
  /** Whether its list of contents is known to lead astray, so that the file is to be looked through instead. */
  isListWrong?: boolean;
  /** A file may have to go through a worker first, which takes its time. With this signal that is given up. */
  givenUp?: AbortSignal;
  /** Whether nobody is going to save the document. Then there may be pictures in it in a way that only pdf.js can unpack. */
  leavesPictures?: boolean;
}

interface ReadingPages extends Reading {
  /** The pages that are shown, as pdf.js gives them (`page.ref`). The document then has exactly these. */
  pages?: PageRef[];
}

/** Where a file begins. Something else may stand before its heading, and pdf.js counts all places from there on. */
export const headingIn = (bytes: Uint8Array): number => Math.max(0, asText(bytes.subarray(0, 1024)).indexOf('%PDF-'));

/** The files that are to be read as pdf.js reads them, whether the list of contents of each is wrong, and what gets Brotli out of it. */
const files = new WeakMap<Uint8Array, { isListWrong: boolean; repack: Repack }>();

/**
 * Opens a file with pdf-lib, to change it and write it again. The password is the one that `openDocument` gives back,
 * null for a file that is not locked. What pdf.js shows is what the person works on, and pdf-lib reads many a file in
 * another way, or gives up on it. So here it is only given what `Places` has found, and that goes by pdf.js.
 * If only the attached files are locked, they still are in what this gives back (see `lockedFiles`), and so is the lock.
 */
export async function load(bytes: Uint8Array, password: string | null, { pages, ...how }: ReadingPages = {}): Promise<PDFDocument> {
  const doc = await loadAsItIs(bytes, password, how);
  mendPages(doc, pages);
  mendEntries(doc);
  return doc;
}

/** The same, but with nothing done yet about what is wrong with its pages. */
export async function loadAsItIs(bytes: Uint8Array, password: string | null, { isListWrong = false, givenUp, leavesPictures }: Reading = {}): Promise<PDFDocument> {
  const file = bytes.subarray(headingIn(bytes));
  const { repack, end } = repacker({ givenUp, leavesPictures });
  files.set(file, { isListWrong, repack });
  const read = async (key?: string) => {
    const doc = await PDFDocument.load(file, { ignoreEncryption: true, updateMetadata: false, password: key });
    const { Root, Encrypt } = doc.context.trailerInfo;
    // All that is known of a locked file is its lock.
    if (!Root) throw new Locked(doc.context.lookup(Encrypt, PDFDict), PDFNull);
    return doc;
  };
  return read(password ?? undefined).catch(async (error: unknown) => {
    // To pdf.js a file with only its attached files locked opens without a password. That is not to say that the empty one is right.
    const open = password === '' ? await read().catch(() => null) : null;
    if (!open) throw error;
    return open;
  }).finally(end);
}

/**
 * pdf-lib reads a file from the beginning to the end, and nothing in it can be set so that it does otherwise. So its own
 * function is replaced for the files that come through here. If a file is locked, pdf-lib calls this twice: once to find
 * the lock, and then with the key for it.
 */
const parsers = PDFParser.prototype as unknown as {
  bytes: { bytes: Uint8Array }; context: PDFContext; cryptoFactory?: Keys; shouldWaitForTick(): boolean; parseDocument(): Promise<PDFContext>;
};
const { parseDocument } = parsers;
parsers.parseDocument = async function () {
  const { bytes: { bytes: file }, context, cryptoFactory: keys } = this;
  const how = files.get(file);
  if (!how) return parseDocument.call(this);
  const [, major, minor] = /^%PDF-(\d+)\.(\d+)/.exec(asText(file.subarray(0, 32))) ?? [];
  if (major && minor) context.header = PDFHeader.forVersion(Number(major), Number(minor));
  const keyFor = keys && keysFrom(keys);
  const anew = new Map<number, PDFRawStream>();
  for (;;) {
    const places = new Places(file, context, how.isListWrong, keyFor, anew);
    try {
      await places.takeAll(() => (this.shouldWaitForTick() ? waitForTick() : undefined), how.repack);
      return context;
    } catch (error) {
      if (error instanceof Locked) {
        context.trailerInfo = { Encrypt: error.lock, ID: context.obj([error.id]) };
        return context;
      }
      if (!(error instanceof InBrotli)) throw error;
      await how.repack([...error.streams.values()], places, true);
      for (const [key, stream] of error.streams) anew.set(key, stream);
    }
  }
};

/**
 * Writes the document out, without what nothing in it points to any more, and without what held only for the file that it came
 * in. Form fields keep the look they have: left to itself, pdf-lib draws some of them anew in a font with Latin letters only.
 * Nearly always an object has the same number in the file. `refIn` tells which one it has.
 */
export async function save(doc: PDFDocument, options: Omit<SaveOptions, 'updateFieldAppearances'> = {}): Promise<Uint8Array> {
  // Fonts and pictures wait until now to be put in. They go in first, or the sweep would take what only they point to.
  await doc.flush();
  dropVoid(doc);
  named.set(doc.context, sweep(doc));
  return doc.save({ ...options, updateFieldAppearances: false }).finally(() => named.delete(doc.context));
}

/** All that something points to, in the documents that `save` is writing. */
const named = new WeakMap<PDFContext, ReadonlySet<PDFRef>>();

/**
 * With a font goes a list of what its glyphs stand for, and by that a text is found and copied. The rules for such
 * lists (Adobe Technical Note 5014) allow 100 entries in a block, and a reader that goes by them can lose the rest.
 * pdf-lib writes a single block, which has hundreds for a page of Chinese. A list that came with a file does not pass
 * through here.
 */
const fonts = CustomFontEmbedder.prototype as unknown as { embedUnicodeCmap(context: Pick<PDFContext, 'flateStream' | 'register'>): PDFRef };
const { embedUnicodeCmap } = fonts;
fonts.embedUnicodeCmap = function (context) {
  return embedUnicodeCmap.call(this, {
    flateStream: (list) => context.flateStream(inBlocks(list as string)),
    register: (stream) => context.register(stream),
  });
};
const inBlocks = (list: string): string =>
  list.replace(/\b\d+ beginbfchar\n([^]*)endbfchar\n/, (_, entries: string) =>
    (entries.match(/(?:^<.+\n){1,100}/gm) ?? [])
      .map((block) => `${block.split('\n').length - 1} beginbfchar\n${block}endbfchar\n`).join(''));

const [RESOURCES, ANNOTS, ...KINDS] = ['Resources', 'Annots', 'Font', 'XObject', 'ExtGState'].map(PDFName.of) as [PDFName, PDFName, ...PDFName[]];

/**
 * Before pdf-lib puts something on a page, it writes the lists that this goes into straight into the page. In a damaged file
 * such a list may lead back to the page, or to itself. Then the page was a part of itself, and to write it had no end. And a
 * list that all the pages share was in the file once for each page that something was put on. So whatever the page only
 * refers to stays where it is.
 */
const { normalize } = PDFPageLeaf.prototype;
PDFPageLeaf.prototype.normalize = function () {
  const { context } = this;
  const list = this.getInheritableAttribute(RESOURCES);
  const resources = context.lookup(list);
  const said: [PDFDict, PDFName, PDFObject | undefined][] = [[this, RESOURCES, list], [this, ANNOTS, this.get(ANNOTS)]];
  if (resources instanceof PDFDict) for (const kind of KINDS) said.push([resources, kind, resources.get(kind)]);
  normalize.call(this);
  // Where a reference led to nothing, there is a new list now.
  for (const [owner, key, ref] of said) if (ref instanceof PDFRef && owner.get(key) === context.lookup(ref)) owner.set(key, ref);
};

/*
 * What follows in pdf-lib takes time that grows with the square of what is in the file. With a few thousand objects nobody
 * notices. But a long report that a screen reader can read has an object for every paragraph and every cell of a table, and
 * to save 200,000 of them took more than a minute and a half.
 */

/** Something in the list of contents that is written at the end of a file. */
interface Entry {
  ref: PDFRef;
}

/**
 * The entries stand in the order of their numbers, and pdf-lib looks for the place of each new one from the front, past all
 * that are there. But they come in that order, so from the end the place is found at once.
 */
const packedLists = PDFCrossRefStream.prototype as unknown as { entries: Entry[]; appendEntry(entry: Entry): void };
packedLists.appendEntry = function (entry) {
  const { entries } = this;
  let at = entries.length;
  while (at > 0 && entries[at - 1]!.ref.objectNumber > entry.ref.objectNumber) at--;
  entries.splice(at, 0, entry);
};

/** The table for old readers has a part for all numbers that follow each other. pdf-lib looks through all parts wherever some are left out. */
const tables = PDFCrossRefSection.prototype as unknown as { subsections: Entry[][]; chunkIdx: number; chunkLength: number; append(entry: Entry): void };
const { append } = tables;
tables.append = function (entry) {
  const last = this.subsections.at(-1)?.at(-1);
  if (!last || entry.ref.objectNumber <= last.ref.objectNumber + 1) return append.call(this, entry);
  this.chunkIdx = this.subsections.push([entry]) - 1;
  this.chunkLength = 1;
};

/** A new page mostly goes to the end, and pdf-lib gets there past all the others. */
const { insertLeafNode } = PDFPageTree.prototype;
PDFPageTree.prototype.insertLeafNode = function (page, index) {
  if (index !== this.Count().asNumber()) return insertLeafNode.call(this, page, index);
  this.pushLeafNode(page);
  return undefined;
};

/**
 * pdf-lib means to pause after every `objectsPerTick` objects that it writes, but does so only where their number is a
 * multiple of that. Packed objects count fifty at a time, and with one other before them the page stood still until all of
 * them were packed.
 */
const writers = PDFWriter.prototype as unknown as {
  context: PDFContext; objectsPerTick: number; shouldWaitForTick(count: number): boolean; serializeToBuffer(): Promise<Uint8Array>;
};
const { serializeToBuffer } = writers;
writers.serializeToBuffer = async function () {
  let written = 0;
  this.shouldWaitForTick = (count) => {
    written += count;
    if (written < this.objectsPerTick) return false;
    written = 0;
    return true;
  };
  const refs = named.get(this.context);
  if (!refs) return serializeToBuffer.call(this);
  const { moved, undo } = setNumbers(this.context, refs, this instanceof PDFStreamWriter);
  try {
    const file = await serializeToBuffer.call(this);
    if (moved) noteMoved(file, moved);
    return file;
  } finally {
    undo();
  }
};

/** From here on a number has to have a point, even if it is a whole one. Without it, some programs give up on all that it is in. */
const LARGE = 2 ** 32;
/** The standard has no larger numbers than about twice this one. */
const LARGEST = 2 ** 127;

const numberOf = PDFNumber.of;
PDFNumber.of = (value) => {
  if (Math.abs(value) < LARGE) return numberOf(value);
  const number = numberOf(Math.max(-LARGEST, Math.min(value, LARGEST)));
  if (Number.isInteger(number.asNumber())) (number as unknown as { stringValue: string }).stringValue += '.0';
  return number;
};

/** What an object is made of, and what it points to. */
export function partsOf(object: PDFObject | undefined): PDFObject[] {
  if (object instanceof PDFDict) return object.values();
  if (object instanceof PDFArray) return object.asArray();
  if (object instanceof PDFStream) return [object.dict];
  // It could not be read, so what it points to is looked for in its bytes: better an object too many than one too few.
  return object instanceof PDFInvalidObject ? namedIn(object) : [];
}

/** Every object of a document, also those that are written within another one. */
export function* everyObject({ context }: PDFDocument): Generator<PDFObject> {
  const open = context.enumerateIndirectObjects().map(([, object]) => object);
  while (open.length > 0) {
    const object = open.pop()!;
    yield object;
    // What it only points to has its own turn.
    for (const part of partsOf(object)) if (!(part instanceof PDFRef)) open.push(part);
  }
}

/**
 * Lets go of everything that nothing in the document points to any more. A program that takes
 * a page out often leaves its pictures in the file, and so does every change that was saved
 * on top of the file instead of into it. No reader shows any of that, but pdf-lib writes it out
 * again with the rest. Among it is the old list of contents of a locked file, which says that
 * the file is locked: left in, it makes pdf-lib take the new file for a locked one.
 * Returns what is pointed to, also where nothing is.
 */
export function sweep(doc: PDFDocument): Set<PDFRef> {
  const { context } = doc;
  const { Root, Info, Encrypt, ID } = context.trailerInfo;
  const reached = new Set<PDFRef>();
  const open: (PDFObject | undefined)[] = [Root, Info, Encrypt, ID];
  while (open.length > 0) {
    const object = open.pop();
    if (object instanceof PDFRef) {
      if (reached.has(object)) continue;
      reached.add(object);
      open.push(context.lookup(object));
    } else {
      for (const part of partsOf(object)) open.push(part);
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref);
  return reached;
}

/** The most units that PDF allows a side of a page. */
const MOST_UNITS = 14_400;

/**
 * A page of this size in points that a picture is to go on. It still has to be put among the pages of the document. In one
 * as large as the plan of a building, a unit stands for several points. What is drawn on it is measured in points all the same.
 */
export function pageFor(doc: PDFDocument, { width, height }: { width: number; height: number }): PDFPage {
  const page = PDFPage.create(doc);
  const unit = Math.max(1, Math.ceil(Math.max(width, height) / MOST_UNITS));
  page.setSize(width / unit, height / unit);
  if (unit > 1) {
    page.node.set(PDFName.of('UserUnit'), PDFNumber.of(unit));
    page.pushOperators(concatTransformationMatrix(1 / unit, 0, 0, 1 / unit, 0, 0));
  }
  return page;
}
