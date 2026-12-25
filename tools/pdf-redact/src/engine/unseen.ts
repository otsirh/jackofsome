import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, type PDFObject } from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { spelledOut } from './hidden.ts';
import { textOn } from './letters.ts';
import { isShort, lettersIn, read, says, squeeze } from './same.ts';

/** Opens a file for reading, as `openDocument` does. */
export type Open = (bytes: Uint8Array) => Promise<{ doc: PDFDocumentProxy; close: () => void }>;

/** Anything shorter turns up by chance among the bytes of a drawing or a font, where nothing says what is a word. */
const SHORTEST_IN_BYTES = 6;

/** What programs write for themselves: dates, versions, the names of fonts, how a field is to look. */
const NOT_SAID = new Set(['Producer', 'Creator', 'CreationDate', 'ModDate', 'LastModified', 'M', 'NM', 'DA', 'DS', 'Lang', 'Registry', 'Ordering', 'Panose', 'CharSet', 'FontFamily']);
/** Here a person may have written a name, but a short number is the program's own: in the name of a field ("Text12"), and in code. */
const NUMBERED = new Set(['T', 'TM', 'JS']);

const name = PDFName.of;
const hex = (text: string) => Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
const isPicture = ({ dict }: PDFRawStream) => dict.lookup(name('Subtype')) === name('Image');
/** The kinds of font that a file holds. The oldest two are told by the length they give. */
const isFont = ({ dict }: PDFRawStream) =>
  dict.has(name('Length1')) || ['Type1C', 'CIDFontType0C', 'OpenType'].some((kind) => dict.lookup(name('Subtype')) === name(kind));

/**
 * A second look, past the text that a reader finds on the pages: at every text the file keeps anywhere, at everything it
 * draws, seen or not, and inside everything in it that is not a picture or the shapes of a font.
 */
export async function outOfSight(bytes: Uint8Array, texts: string[], open: Open): Promise<Set<string>> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const found = new Set<string>();
  const look = (written: string, sought: string[]) => {
    const said = read(written);
    for (const text of sought) if (!found.has(text) && says(said, text)) found.add(text);
  };
  const hasLetters = (text: string) => /\p{L}/u.test(text);
  const long = texts.filter((text) => lettersIn(text) >= SHORTEST_IN_BYTES);
  /** Those that have to be looked for where a stream says something, and not just anywhere in it. */
  const others = texts.filter((text) => !long.includes(text));

  const walk = (object: PDFObject | undefined, key = ''): void => {
    if (object instanceof PDFString || object instanceof PDFHexString) {
      if (NOT_SAID.has(key)) return;
      const written = object.decodeText();
      if (key === 'RC' || key === 'RV') passagesOf(written).forEach((passage) => look(passage, texts));
      else look(spelledOut(written), NUMBERED.has(key) ? texts.filter((text) => hasLetters(text) || !isShort(text)) : texts);
    } else if (object instanceof PDFArray) {
      // The colours of a picture are a string too.
      if (object.size() === 0 || object.get(0) !== name('Indexed')) object.asArray().forEach((each) => walk(each, key));
    } else if (object instanceof PDFDict) {
      for (const [entry, value] of object.entries()) {
        const target = doc.context.lookup(value);
        // An attached file, and code, are a text from end to end.
        if (entry === name('EF') && target instanceof PDFDict) target.values().forEach((file) => lookThrough(doc.context.lookup(file), others));
        else if (entry === name('JS') && target instanceof PDFRawStream) lookThrough(target, others.filter(hasLetters));
        else walk(value, entry.decodeText());
      }
    } else if (object instanceof PDFRawStream) {
      walk(object.dict);
      if (isPicture(object) || isFont(object)) return;
      const content = contentOf(object);
      const plain = new TextDecoder().decode(content);
      // The way a page writes plain text, with a line that was written in pieces put together again.
      const drawn = squeeze(new TextDecoder('latin1').decode(content).replace(/\)\s*-?[\d.]+\s*\(/g, ''));
      // The way a description of the document is written.
      const described = squeeze(plain);
      for (const text of long) {
        const key = squeeze(text);
        // Letters are as often spelled out by their numbers.
        if (drawn.includes(key) || drawn.includes(hex(text.replace(/\s+/g, ''))) || described.includes(key)) found.add(text);
      }
      if (isXml(plain)) {
        passagesOf(plain).forEach((passage) => look(passage, others.filter(hasLetters)));
        // Numbers in it are sizes, dates and versions, but where people write: the title, who made it, what it is about.
        for (const [own] of plain.matchAll(/<dc:(\w+)[\s>].*?<\/dc:\1>|\sdc:\w+\s*=\s*"[^"]*"/gs)) passagesOf(own).forEach((passage) => look(passage, others));
      }
    }
  };
  const lookThrough = (object: PDFObject | undefined, sought: string[]) => {
    if (!(object instanceof PDFRawStream)) return;
    const written = new TextDecoder().decode(contentOf(object));
    if (written.includes('\0')) return; // Not a text: a picture, or a file that is packed itself.
    (isXml(written) ? passagesOf(written) : written.split(/[\r\n]+/)).forEach((passage) => look(passage, sought));
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) walk(object);

  if (found.size < texts.length) {
    const { doc: opened, close } = await open(await unfolded(doc));
    try {
      for (let number = 1; number <= opened.numPages; number++) {
        const page = await opened.getPage(number);
        look(await textOn(page), texts);
        page.cleanup();
      }
    } finally {
      close();
    }
  }
  return found;
}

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

function contentOf(stream: PDFRawStream): Uint8Array {
  try {
    return unpacked(stream, { upToDamage: true });
  } catch {
    return stream.contents; // Packed in a way that only a reader of pictures knows.
  }
}
