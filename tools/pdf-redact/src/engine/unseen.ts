import {
  PDFArray, PDFDict, pdfDocEncodingDecode, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFPageLeaf, PDFPageTree, PDFRawStream, PDFRef, PDFString,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import { withoutNotes } from '@jackofsome/pdf/notes';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { spelledOut } from './hidden.ts';
import { textOn } from './letters.ts';
import { isShort, lettersIn, read, says, squeeze, UNREAD } from './same.ts';

/** Opens a file for reading, as `openDocument` does. */
export type Open = (bytes: Uint8Array) => Promise<{ doc: PDFDocumentProxy; close: () => void }>;

/** What the file has that only some other program can look into, so that it may hold anything. */
export interface Closed {
  /** What a file is called that is attached to a page. Other data has no name. */
  name?: string;
  /** How many there are of it. */
  count: number;
  /** Zero-based pages that it is on. */
  pages: number[];
}

/** Anything shorter turns up by chance among the bytes of a drawing or a font, where nothing says what is a word. */
const SHORTEST_IN_BYTES = 6;

/** What programs write for themselves: dates, versions, the names of fonts, how a field is to look. */
const NOT_SAID = new Set(['Producer', 'Creator', 'CreationDate', 'ModDate', 'LastModified', 'M', 'NM', 'DA', 'DS', 'Lang', 'Registry', 'Ordering', 'Panose', 'CharSet', 'FontFamily']);
/** Here a person may have written a name, but a short number is the program's own: in the name of a field ("Text12"), and in code. */
const NUMBERED = new Set(['T', 'TM', 'JS']);

const name = PDFName.of;
const hex = (text: string) => Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
const isPicture = ({ dict }: PDFRawStream) => dict.lookup(name('Subtype')) === name('Image');

/**
 * A second look, past the text that a reader finds on the pages: at every text the file keeps anywhere, at everything it
 * draws, seen or not, and inside everything in it that is not known to say nothing. What it cannot look into is `closed`,
 * for of that nobody may say that the texts are not in it.
 */
export async function outOfSight(bytes: Uint8Array, texts: string[], open: Open): Promise<{ found: Set<string>; closed: Closed[] }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const { silent, drawings, plain, files } = streamsOf(doc);
  const found = new Set<string>();
  const closed = new Set<PDFObject>();
  const look = (written: string, sought: string[]) => {
    const left = sought.filter((text) => !found.has(text));
    if (left.length === 0) return;
    const said = read(written);
    for (const text of left) if (says(said, text)) found.add(text);
  };
  const hasLetters = (text: string) => /\p{L}/u.test(text);
  const long = texts.filter((text) => lettersIn(text) >= SHORTEST_IN_BYTES);
  /** Those that have to be looked for where a stream says something, and not just anywhere in it. */
  const others = texts.filter((text) => !long.includes(text));

  const walk = (object: PDFObject | undefined, key = ''): void => {
    if (object instanceof PDFString || object instanceof PDFHexString) {
      if (NOT_SAID.has(key)) return;
      const written = decoded(object.asBytes(), true);
      if (written.length > LONGEST_MARK && NO_TEXT.test(written)) closed.add(object);
      if (key === 'RC' || key === 'RV') passagesOf(written).forEach((passage) => look(passage, texts));
      else look(spelledOut(written), NUMBERED.has(key) ? texts.filter((text) => hasLetters(text) || !isShort(text)) : texts);
    } else if (object instanceof PDFArray) {
      const kind = object.get(0);
      // An ink is called what somebody chose, and there may be a list of them.
      if (kind === name('Separation') || kind === name('DeviceN')) lookAtNames(below(object.lookup(1)));
      // The table of colours that a picture has is a string too, and comes last.
      object.asArray().slice(0, kind === name('Indexed') ? -1 : undefined).forEach((each) => walk(each, key));
    } else if (object instanceof PDFDict) {
      lookAtNames(chosenIn(object));
      for (const [entry, value] of object.entries()) walk(value, entry.decodeText());
    } else if (object instanceof PDFRawStream) {
      const type = object.dict.lookup(name('Type'));
      // The file's own list of its objects. They are looked at one by one, and the rest of it are words of the format.
      if (type === name('ObjStm') || type === name('XRef')) return;
      walk(object.dict);
      if (files.has(object) || !silent.has(object)) lookInto(object, contentOf(object));
    } else if (object instanceof PDFInvalidObject) {
      // Damaged, and copied as it is.
      const content = new Uint8Array(object.sizeInBytes());
      object.copyBytesInto(content, 0);
      lookInto(object, { content, isAll: true });
    }
  };
  /** The names that somebody chose are as good as a text. A short one is mostly a program's own. */
  const lookAtNames = (names: (PDFObject | undefined)[]) => names.forEach((one) => one instanceof PDFName && look(decoded(one.asBytes(), false), long));

  const lookInto = (object: PDFObject, { content, isAll }: { content: Uint8Array; isAll: boolean }) => {
    const isFile = files.has(object);
    const isDrawing = drawings.has(object);
    const written = decoded(content, plain.has(object));
    // An attached text may still spell its letters in some way of its own, as a saved mail does. So it is never said to be read.
    if (isFile || !isAll || (!isDrawing && (NO_TEXT.test(written) || LONG_WORD.test(written)))) closed.add(object);
    if (texts.length === 0) return;

    const commands = new TextDecoder('latin1').decode(content);
    // The way a page writes plain text, with a line that was written in pieces put together again.
    const drawn = squeeze(commands.replace(/\)\s*-?[\d.]+\s*\(/g, ''));
    // The way a description of the document is written.
    const described = squeeze(written);
    for (const text of long) {
      const key = squeeze(text);
      // Letters are as often spelled out by their numbers.
      if (drawn.includes(key) || drawn.includes(hex(text.replace(/\s+/g, ''))) || described.includes(key)) found.add(text);
    }
    if (isDrawing) {
      // What is read out in place of a part of it. Often that is only a letter or two of a word, and says nothing by itself.
      for (const [, plainly, byNumbers] of commands.matchAll(READ_OUT)) {
        const said = decoded((byNumbers === undefined ? PDFString.of(plainly!) : PDFHexString.of(byNumbers.replace(/\s+/g, ''))).asBytes(), true);
        if (lettersIn(said) >= SHORTEST_IN_BYTES) look(said, texts);
      }
    } else if (!written.includes('\0')) {
      // A text from end to end. Numbers in code and in descriptions are sizes, dates and versions.
      (isXml(written) ? passagesOf(written) : written.split(/[\r\n]+/)).forEach((passage) => look(passage, isFile ? others : others.filter(hasLetters)));
      // But not where people write in a description: the title, who made it, what it is about.
      for (const [own] of written.matchAll(/<dc:(\w+)[\s>].*?<\/dc:\1>|\sdc:\w+\s*=\s*"[^"]*"/gs)) passagesOf(own).forEach((passage) => look(passage, others));
    }
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) walk(object);
  // Before the file is changed below.
  const rows = rowsOf(doc, closed, files);

  if (found.size < texts.length) {
    const { doc: opened, close } = await open(await unfolded(doc));
    try {
      for (let number = 1; number <= opened.numPages; number++) {
        const page = await opened.getPage(number);
        look((await textOn(page)).text, texts);
        page.cleanup();
      }
    } finally {
      close();
    }
  }
  return { found, closed: rows };
}

/** What is known of the streams in a file, by what they say of themselves and by the entries that lead to them. */
interface Streams {
  /** Numbers for a program, which say nothing. */
  silent: ReadonlySet<PDFObject | undefined>;
  /** What is drawn on a page, and the tables that tell which letters are meant. A reader reads these, and so does the check. */
  drawings: ReadonlySet<PDFObject | undefined>;
  /** The long text of a field, and code. The format says how the letters in them are written. */
  plain: ReadonlySet<PDFObject | undefined>;
  /** Attached files, and what they are called. */
  files: ReadonlyMap<PDFObject | undefined, string>;
}

/** The shapes of a font and which of them are there, the pieces that a scan is put together from, the colours of a press. */
const SILENT = ['FontFile', 'FontFile2', 'FontFile3', 'CIDToGIDMap', 'CIDSet', 'JBIG2Globals', 'DestOutputProfile'].map(name);
const PLAIN = ['V', 'DV', 'RV', 'RC', 'JS'].map(name);
/** The entries of a function, of a change from one colour to another, and of the dots that a press mixes its colours from. */
const OF_NUMBERS = ['FunctionType', 'ShadingType', 'HalftoneType'].map(name);

function streamsOf({ context }: PDFDocument): Streams {
  const [silent, drawings, plain] = [new Set<PDFObject | undefined>(), new Set<PDFObject | undefined>(), new Set<PDFObject | undefined>()];
  const files = new Map<PDFObject | undefined, string>();
  const walk = (object: PDFObject): void => {
    if (object instanceof PDFRawStream) {
      const { dict } = object;
      // A photo has room for more than its picture. That stayed behind, but not where nobody can tell the one from the other.
      if (isPicture(object) ? withoutNotes(object) === object : OF_NUMBERS.some((key) => dict.has(key))) silent.add(object);
      if (dict.has(name('BBox')) || dict.has(name('CMapName'))) drawings.add(object);
      walk(dict);
    } else if (object instanceof PDFArray) {
      // How a device shows its colours, and the table of those that a picture has, come last in their lists.
      if (object.get(0) === name('ICCBased') || object.get(0) === name('Indexed')) silent.add(object.lookup(object.size() - 1));
      object.asArray().forEach(walk);
    } else if (object instanceof PDFDict) {
      for (const key of SILENT) silent.add(object.lookup(key));
      for (const key of PLAIN) plain.add(object.lookup(key));
      for (const drawing of [object.lookup(name('ToUnicode')), ...below(object.lookup(name('CharProcs')))]) drawings.add(drawing);
      if (object instanceof PDFPageLeaf) for (const part of below(object.lookup(name('Contents')))) drawings.add(part);
      for (const file of below(object.lookup(name('EF')))) files.set(file, fileName(object));
      object.values().forEach(walk);
    }
  };
  for (const [, object] of context.enumerateIndirectObjects()) walk(object);
  return { silent, drawings, plain, files };
}

/** What is right below: the entries of a dictionary or a list, or the object itself if it is neither. */
function below(object: PDFObject | undefined): (PDFObject | undefined)[] {
  if (object instanceof PDFArray) return object.asArray().map((_, index) => object.lookup(index));
  return object instanceof PDFDict ? object.keys().map((key) => object.lookup(key)) : [object];
}

/** What an attached file is called, without the folders that it was in. */
function fileName(file: PDFDict): string {
  const written = [file.lookup(name('UF')), file.lookup(name('F'))].find((one) => one instanceof PDFString || one instanceof PDFHexString);
  return (written ? decoded(written.asBytes(), true) : '').split(/[\\/]/).at(-1)!;
}

/** The names in a dictionary that somebody chose: how a box may look once it is ticked, what a field is set to, which stamp it is. The others are words of the format. */
function chosenIn(dict: PDFDict): (PDFObject | undefined)[] {
  const looks = below(dict.lookup(name('AP'))).flatMap((look) => (look instanceof PDFDict ? look.keys() : []));
  const isStamp = dict.lookup(name('Subtype')) === name('Stamp');
  return [...looks, ...['V', 'DV', 'AS', ...(isStamp ? ['Name'] : [])].map((key) => dict.lookup(name(key)))];
}

/** What is closed the way a person is told of it: what it is called, how many there are, and on which pages. */
function rowsOf(doc: PDFDocument, closed: ReadonlySet<PDFObject>, files: Streams['files']): Closed[] {
  if (closed.size === 0) return [];
  const pages = pagesOf(doc, closed);
  const rows = new Map<string, { count: number; on: Set<number> }>();
  for (const object of closed) {
    const own = files.get(object) ?? '';
    const row = rows.get(own) ?? { count: 0, on: new Set() };
    row.count++;
    for (const page of pages.get(object)!) row.on.add(page);
    rows.set(own, row);
  }
  return Array.from(rows, ([own, { count, on }]) => ({ ...(own && { name: own }), count, pages: [...on].sort((a, b) => a - b) }));
}

/** Which pages (zero-based) lead to each of these, but not by way of another page or of a note on that one. */
function pagesOf(doc: PDFDocument, sought: ReadonlySet<PDFObject>): Map<PDFObject, number[]> {
  const pages = doc.getPages().map(({ node }) => node);
  const owner = new Map<PDFObject | undefined, number>();
  pages.forEach((page, index) => [page, ...below(page.lookup(name('Annots')))].forEach((own) => owner.set(own, index)));
  // What a page takes from above is its own as well. But the list of all pages, which is there too, belongs to none of them.
  for (const page of pages) page.ascend((node) => node instanceof PDFPageTree && owner.set(node.lookup(name('Kids')), -1));
  const found = new Map(Array.from(sought, (object): [PDFObject, number[]] => [object, []]));
  pages.forEach((page, index) => {
    const seen = new Set<PDFObject>();
    const open: (PDFObject | undefined)[] = [page];
    while (open.length > 0) {
      const object = open.pop();
      if (!object || seen.has(object) || (owner.get(object) ?? index) !== index) continue;
      seen.add(object);
      found.get(object)?.push(index);
      const inside = object instanceof PDFRawStream ? object.dict : object;
      if (inside instanceof PDFDict || inside instanceof PDFArray) for (const part of below(inside)) open.push(part);
    }
  });
  return found;
}

/** What no text has in it, and packed data hardly ever goes without. */
const NO_TEXT = /[\0-\x08\x0e-\x1f\ufffd]/;
/** Packed data may also be written in letters. Then it is one word, longer than any but the address of a link. */
const LONG_WORD = /(?<![\w+/=-])[\w+/=-]{200}/;
/** Up to this long a string may be only a mark by which a program knows something again. */
const LONGEST_MARK = 64;

const UTF8 = new TextDecoder();
/** What a text is written in, by the mark at its start. In a string of the file it may be UTF-8 since PDF 2.0, which pdf-lib does not know yet. */
const MARKED: [writing: TextDecoder, ...mark: number[]][] =
  [[UTF8, 0xef, 0xbb, 0xbf], [new TextDecoder('utf-16be'), 0xfe, 0xff], [new TextDecoder('utf-16le'), 0xff, 0xfe]];

/**
 * What is written in these bytes: in the way that a mark at their start says, in UTF-8, or in one byte for each letter. For
 * a plain text of the file itself the format says which letter that is. Elsewhere it may be of any alphabet, and where
 * nobody can tell, the sign for a letter that cannot be read stands in its place.
 */
function decoded(content: Uint8Array, isPlain: boolean): string {
  const [marked] = MARKED.find(([, ...mark]) => mark.every((byte, index) => content[index] === byte)) ?? [];
  const text = (marked ?? UTF8).decode(content);
  if (marked || !text.includes(UNREAD)) return text;
  if (isPlain) return pdfDocEncodingDecode(content);
  // Only the languages of western Europe can be told. There the letters with a mark stand between others, and not three in a row.
  const western = new TextDecoder('latin1').decode(content);
  return /[^\0-\x7f]{3}/.test(western) ? text : western;
}

/** Beside a drawing, what is read out in its place. A bracket in it has a backslash before it, or comes in a pair. */
const READ_OUT = /\/(?:ActualText|Alt|E)\s*(?:\(((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*)\)|<([\dA-Fa-f\s]*)>)/g;

const isXml = (text: string) => /^\s*</.test(text);

/** What an XML text says, a passage at a time: between its tags, and in them. */
const passagesOf = (xml: string): string[] =>
  Array.from(xml.matchAll(/(?:^|>)([^<>]+)|\s(?!xmlns|style|x:|xfa:)[\w:.-]+\s*=\s*"([^"]*)"/g), ([, between, value]) => between ?? value ?? '');

/** Farther than anything is drawn. */
const EDGE = 1e6;
/** How many drawings go on one page. The text of a page is taken whole, and there may be thousands of them. */
const TOGETHER = 20;

/**
 * The same file with all that it draws in sight: its pages without an edge, and on pages of their own the looks of stamps and
 * whatever else is drawn only over a page, or not at all. In a drawing the letters are numbers of shapes in a font. Only a
 * reader can tell what they say, and it leaves all of this out of the text of a page.
 */
async function unfolded(doc: PDFDocument): Promise<Uint8Array> {
  const { context } = doc;
  const drawings: PDFRef[] = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    if (isPicture(object)) {
      // A reader of text does not look at them, and they are most of the file. What is empty is not packed either, or
      // the reader would complain of it.
      for (const packing of ['Filter', 'DecodeParms']) object.dict.delete(name(packing));
      context.assign(ref, PDFRawStream.of(object.dict, new Uint8Array()));
    } else if (object.dict.has(name('BBox'))) {
      object.dict.set(name('Subtype'), name('Form'));
      drawings.push(ref);
    }
  }
  for (let first = 0; first < drawings.length; first += TOGETHER) {
    const own = drawings.slice(first, first + TOGETHER);
    const { node } = doc.addPage();
    node.set(name('Resources'), context.obj({ XObject: Object.fromEntries(own.map((ref, index) => [`X${index}`, ref])) }));
    // Each on a line of its own, so that no two of them read as one word.
    node.set(name('Contents'), context.register(context.stream(own.map((_, index) => `q 1 0 0 1 0 ${index * 100} cm /X${index} Do Q`).join('\n'))));
  }
  for (const { node } of doc.getPages()) for (const box of ['MediaBox', 'CropBox']) node.set(name(box), context.obj([-EDGE, -EDGE, EDGE, EDGE]));
  // Nobody keeps this file, and packing thousands of objects takes longer than reading them.
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
}

/** What a stream has in it, or as much of that as can be had. */
function contentOf(stream: PDFRawStream): { content: Uint8Array; isAll: boolean } {
  for (const upToDamage of [false, true]) {
    try {
      return { content: unpacked(stream, { upToDamage }), isAll: !upToDamage };
    } catch {
      // Damaged, or packed in a way that nobody here knows.
    }
  }
  return { content: stream.contents, isAll: false };
}
