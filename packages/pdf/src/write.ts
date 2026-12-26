import {
  CustomFontEmbedder, mergeUint8Arrays, ParseSpeeds, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject,
  PDFName, PDFObjectParser, PDFParser, PDFRef, PDFStream,
  type LoadOptions, type PDFContext, type PDFObject, type PDFString, type SaveOptions,
} from '@cantoo/pdf-lib';
import { asBytes, asText, lastPlaceOf } from './bytes.ts';
import { mendEntries, mendPages, type PageRef } from './page-tree.ts';
import { respellTrailers, respellUnread } from './respell.ts';

export interface Reading extends Pick<LoadOptions, 'parseSpeed'> {
  /** The pages that are shown, as pdf.js gives them (`page.ref`). The document then has exactly these. */
  pages?: PageRef[];
}

/**
 * Opens a file with pdf-lib, to change it and write it again. The password is the one that
 * `openDocument` gives back, null for a file that is not locked. pdf-lib cannot tell that by
 * itself: it goes by every list of contents in the file, also by an old one that a program left
 * in when it unlocked the file, and so takes such a file for locked.
 *
 * pdf.js shows many a damaged file that pdf-lib gives up on, or reads in another way. What it
 * shows is what the person works on, so whatever pdf-lib takes otherwise is put right here.
 */
export async function load(bytes: Uint8Array, password: string | null, { pages, ...options }: Reading = {}): Promise<PDFDocument> {
  let file = asTaken(bytes);
  let doc = await read(file, password, options).catch(() => {
    file = respellTrailers(file);
    return read(file, password, options);
  });
  const isLocked = password !== null;
  const respelled = respellUnread(file, doc.context, isLocked);
  if (respelled !== file) {
    doc = await read(respelled, password, options);
    // What pdf-lib cannot unlock it does not read either, and no other spelling helps against that.
    if (isLocked && respellUnread(respelled, doc.context, isLocked) !== respelled) throw new Error('Not all of the file can be unlocked for writing');
  }
  keepNumbers(doc.context);
  mendPages(doc, pages);
  mendEntries(doc.context);
  return doc;
}

async function read(bytes: Uint8Array, password: string | null, options: Pick<LoadOptions, 'parseSpeed'>): Promise<PDFDocument> {
  // In larger steps than pdf-lib takes by itself: a browser makes a tab in the background wait a second after each.
  const asItIs = { parseSpeed: ParseSpeeds.Fast, ...options, ignoreEncryption: true, updateMetadata: false };
  const doc = await PDFDocument.load(bytes, asItIs);
  const { Info, ID, Encrypt } = doc.context.trailerInfo;
  // A tool may have made an open copy of a locked file, and still have the password. If the word for a lock is there all
  // the same, the file is a locked one, and pdf-lib has passed over it.
  if (password === null || (!Encrypt && lastPlaceOf(LOCK, bytes) < 0)) {
    // What the old list said is not passed on: the new file would say that it is locked, and nothing in it is.
    delete doc.context.trailerInfo.Encrypt;
    return doc;
  }
  // A file may lock its pages in one way and its texts in another, or leave one of the two open. pdf-lib unlocks
  // everything in the way meant for the texts, and the pages would come out blank.
  const lock = doc.context.lookup(Encrypt, PDFDict);
  const [pages, texts] = ['StmF', 'StrF'].map((what) => lock.lookup(PDFName.of(what)) ?? PDFName.of('Identity'));
  if (pages !== texts) throw new Error('The file locks its pages and its texts in different ways');
  // The name of the file is a part of the key. A file without one is locked with an empty one, and pdf-lib asks for it.
  const id = doc.context.lookup(ID);
  const named = id instanceof PDFArray && id.size() > 0 ? bytes : mergeUint8Arrays([bytes, asBytes('\ntrailer\n<< /ID [<> <>] >>\n')]);
  const unlocked = await PDFDocument.load(named, { ...asItIs, password });
  // A packed list of contents is lost when pdf-lib unlocks the file, and with it where the title,
  // the author and the dates are. The list itself is never locked, so it is read from the file as it came.
  unlocked.context.trailerInfo.Info ??= Info;
  return unlocked;
}

// Two things that pdf-lib does wrong while it reads a file. Nothing in it can be set so that it does otherwise, and
// afterwards it is too late, so its own functions are replaced.

/**
 * pdf-lib unlocks a string in round brackets, and leaves out the backslashes that it needs in front of every bracket
 * and backslash in it. In a text of two bytes to a character Щ is enough: the string does not end where it should, and
 * all that is packed together with it in the new file is lost, the fonts of the pages too. Here what it unlocks comes
 * in hex, where no byte means anything.
 */
const objects = PDFObjectParser.prototype as unknown as { cryptoFactory?: object; parseString(ref?: PDFRef): PDFString | PDFHexString };
const { parseString } = objects;
objects.parseString = function (ref) {
  const string = parseString.call(this, ref);
  return this.cryptoFactory && ref ? PDFHexString.fromBytes(asBytes(string.asString())) : string;
};

/**
 * A file says which object its catalog is, and the catalog leads to the pages. If that object does not say that it is a
 * catalog, pdf-lib takes any other one that is still in the file, and with it an old list of pages, or an empty one. To
 * pdf.js it is enough that the object leads to a list.
 */
const files = PDFParser.prototype as unknown as { context: PDFContext; maybeRecoverRoot(): void };
const { maybeRecoverRoot } = files;
files.maybeRecoverRoot = function () {
  const catalog = this.context.lookup(this.context.trailerInfo.Root);
  if (catalog instanceof PDFDict && catalog.lookup(PDFName.of('Pages')) instanceof PDFDict) return;
  maybeRecoverRoot.call(this);
};

const HEADING = '%PDF-';
const ENDING = asBytes('startxref');
const LOCK = asBytes('/Encrypt');

/** The part of the file that pdf.js goes by, with a heading, without which pdf-lib does not begin. */
function asTaken(bytes: Uint8Array): Uint8Array {
  const beginning = asText(bytes.subarray(0, 1024));
  const from = Math.max(0, beginning.indexOf(HEADING));
  const file = bytes.subarray(from);
  const taken = file.subarray(0, endOf(file));
  return /^%PDF-\d+\.\d+/.test(beginning.slice(from)) ? taken : mergeUint8Arrays([asBytes(`${HEADING}1.7\n`), taken]);
}

/**
 * pdf.js goes by the last `startxref` in the file, and so by the list of contents that it leads to. What comes after it
 * was still being added when the file was cut off, and is not shown. pdf-lib would take it in, and a page that nobody
 * has seen would be in the new file. If the file was cut off right in that line, pdf-lib does not even begin.
 */
function endOf(file: Uint8Array): number {
  const at = lastPlaceOf(ENDING, file);
  if (at < 0) return file.length;
  const [ending, place] = /^startxref\s+(\d+)/.exec(asText(file.subarray(at, at + 40))) ?? [];
  if (!ending) return at;
  const list = asText(file.subarray(Number(place), Number(place) + 8192));
  return /^\s*(?:xref\b|\d+\s+\d+\s+obj\b[^]*?\/XRef\b)/.test(list) ? at + ending.length : file.length;
}

/** The standard allows no more objects in a file. A higher number is a damaged one, and readers do not go along with it. */
const MOST_OBJECTS = 8_388_607;

/**
 * Something in a file may point to an object that is not there, and to readers that is nothing. pdf-lib gives a new
 * object the number after the last one that is there. If the missing one had that number, what points to it would then
 * have the new object: the text of a page would come out in another font, as letters without a meaning.
 */
function keepNumbers(context: PDFContext): void {
  const open: (PDFObject | undefined)[] = context.enumerateIndirectObjects().map(([, object]) => object);
  while (open.length > 0) {
    const object = open.pop();
    for (const part of partsOf(object)) open.push(part);
    if (!(object instanceof PDFRef) || object.objectNumber > MOST_OBJECTS) continue;
    context.largestObjectNumber = Math.max(context.largestObjectNumber, object.objectNumber);
  }
}

/**
 * Writes the document out, without what nothing in it points to any more. Form fields keep the
 * look they have: left to itself, pdf-lib draws some of them anew in a font with Latin letters only.
 */
export async function save(doc: PDFDocument, options: Omit<SaveOptions, 'updateFieldAppearances'> = {}): Promise<Uint8Array> {
  // Fonts and pictures wait until now to be put in. They go in first, or the sweep would take what only they point to.
  await doc.flush();
  sweep(doc);
  return doc.save({ ...options, updateFieldAppearances: false });
}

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
  list.replace(/\d+ beginbfchar\n([^]*)endbfchar\n/, (_, entries: string) =>
    (entries.match(/(?:<.+\n){1,100}/g) ?? [])
      .map((block) => `${block.split('\n').length - 1} beginbfchar\n${block}endbfchar\n`).join(''));

/** A reference as it is written in a file: two numbers and an R. */
const WRITTEN = /(\d+)\s+(\d+)\s+R/g;

/** What an object is made of, and what it points to. */
export function partsOf(object: PDFObject | undefined): PDFObject[] {
  if (object instanceof PDFDict) return object.values();
  if (object instanceof PDFArray) return object.asArray();
  if (object instanceof PDFStream) return [object.dict];
  if (!(object instanceof PDFInvalidObject)) return [];
  // It could not be read, so what it points to is looked for in its bytes: better an object too many than one too few.
  const bytes = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(bytes, 0);
  return [...asText(bytes).matchAll(WRITTEN)].map(([, number, generation]) => PDFRef.of(Number(number), Number(generation)));
}

/**
 * Lets go of everything that nothing in the document points to any more. A program that takes
 * a page out often leaves its pictures in the file, and so does every change that was saved
 * on top of the file instead of into it. No reader shows any of that, but pdf-lib writes it out
 * again with the rest. Among it is the old list of contents of a locked file, which says that
 * the file is locked: left in, it makes pdf-lib take the new file for a locked one.
 */
export function sweep(doc: PDFDocument): void {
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
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!reached.has(ref)) context.delete(ref);
  }
}
