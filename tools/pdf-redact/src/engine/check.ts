import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFObject,
} from '@cantoo/pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { annotationTexts, tidy } from './hidden.ts';

/** A text from under the boxes that the finished file still holds. */
export interface Leftover {
  text: string;
  /** Zero-based pages that still show it. None: it is in the file, but where no page shows it. */
  pages: number[];
}

/** Anything shorter turns up by chance inside other words. */
const SHORTEST = 4;
/** And among the bytes of a drawing or a font, where nothing says what is a word. */
const SHORTEST_IN_BYTES = 6;

/**
 * Looks in the finished file for what was under the boxes. `doc` is that file, opened again the way
 * a reader would open it. Every page with a box has to be a picture by now, with no text at all:
 * `redacted` has what each of them still showed outside its boxes, which the picture shows too.
 * There and on the other pages the same words may be written once more, and then the person should know.
 */
export async function check(bytes: Uint8Array, doc: PDFDocumentProxy, hidden: string[], redacted: ReadonlyMap<number, string>): Promise<Leftover[]> {
  const sought = terms(hidden);
  const pages = new Map<string, number[]>();
  for (let index = 0; index < doc.numPages; index++) {
    const page = await doc.getPage(index + 1);
    // In the same way as the text under the boxes was read. Letters that pdf.js takes apart itself, it may put in another order.
    const { items } = await page.getTextContent({ disableNormalization: true });
    const annotations = (await page.getAnnotations({ intent: 'any' })) as object[];
    page.cleanup();
    let said = [...items.map((item) => ('str' in item ? item.str : '')), ...annotations.flatMap(annotationTexts)].join('\n');
    const shown = redacted.get(index);
    if (shown !== undefined) {
      if (said.trim() !== '' || annotations.length > 0) throw new Error(`Page ${index + 1} was not left as a picture only`);
      said = shown;
    }
    const text = squeeze(said);
    for (const key of sought.keys()) if (text.includes(key)) pages.set(key, [...(pages.get(key) ?? []), index]);
  }

  const unseen = new Map([...sought].filter(([key]) => !pages.has(key)));
  const buried = unseen.size > 0 ? await inBytes(bytes, unseen) : new Set<string>();
  return [...sought].filter(([key]) => pages.has(key) || buried.has(key)).map(([key, text]) => ({ text, pages: pages.get(key) ?? [] }));
}

/**
 * Whether the name of the file says what was under the boxes. A statement is often named after its
 * account and a contract after its person, and the name goes wherever the file goes.
 */
export function named(fileName: string, hidden: string[]): boolean {
  // A name is written with whatever its program allows between the words.
  const plain = (text: string) => squeeze(text).replace(/[^\p{L}\p{N}]/gu, '');
  const name = plain(fileName);
  return [...terms(hidden).values()].map(plain).some((key) => lettersIn(key) >= SHORTEST && name.includes(key));
}

/** What to look for, by how it is compared: each line from under the boxes, and the long numbers in it on their own. */
function terms(hidden: string[]): Map<string, string> {
  const sought = new Map<string, string>();
  const add = (text: string) => {
    const key = squeeze(text);
    if (lettersIn(key) >= SHORTEST && !sought.has(key)) sought.set(key, text);
  };
  for (const line of hidden) {
    add(line);
    // A long number or an address for mail says whose the document is wherever it stands, also when
    // the box took more of the line with it. A number may be written in groups.
    for (const number of line.match(/\p{N}(?:[ .\-/]?\p{N})+/gu) ?? []) if (number.replace(/\P{N}/gu, '').length >= 6) add(number);
    for (const word of line.split(' ')) if (word.includes('@')) add(tidy(word));
  }
  return sought;
}

/**
 * The same text is the same however it is spaced and whichever case it is in. Letters are taken apart
 * and not put together ("й" is "и" and its mark), and the Greek "ς" is any "σ", so that a text comes out
 * the same whether it is taken whole or a letter at a time.
 */
export const squeeze = (text: string) => text.normalize('NFKD').toLowerCase().replace(/ς/g, 'σ').replace(/\s+/g, '');
/** How long a squeezed text is as people count, with its letters put together again. */
const lettersIn = (key: string) => key.normalize('NFC').length;

const name = PDFName.of;
const hex = (text: string) => Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/**
 * A second look, past what a reader shows: at every text the file keeps anywhere, and inside
 * everything in it that is not a picture or the shapes of a font.
 */
async function inBytes(bytes: Uint8Array, sought: ReadonlyMap<string, string>): Promise<Set<string>> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const found = new Set<string>();
  const read = (object: PDFObject): void => {
    if (object instanceof PDFString || object instanceof PDFHexString) {
      const said = squeeze(object.decodeText());
      for (const key of sought.keys()) if (said.includes(key)) found.add(key);
    } else if (object instanceof PDFArray) {
      object.asArray().forEach(read);
    } else if (object instanceof PDFDict) {
      object.values().forEach(read);
    } else if (object instanceof PDFRawStream) {
      read(object.dict);
      if (object.dict.lookup(name('Subtype')) === name('Image') || object.dict.has(name('Length1'))) return;
      const content = unpacked(object);
      // The way a page writes plain text, with a line that was written in pieces put together again.
      const drawn = squeeze(new TextDecoder('latin1').decode(content).replace(/\)\s*-?[\d.]+\s*\(/g, ''));
      // The way a description of the document is written.
      const described = squeeze(new TextDecoder().decode(content));
      for (const [key, text] of sought) {
        if (lettersIn(key) < SHORTEST_IN_BYTES) continue;
        // Letters are as often spelled out by their numbers.
        if (drawn.includes(key) || drawn.includes(hex(text.replace(/\s+/g, ''))) || described.includes(key)) found.add(key);
      }
    }
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) read(object);
  return found;
}

function unpacked(stream: PDFRawStream): Uint8Array {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return stream.contents; // Packed in a way that only a reader of pictures knows.
  }
}
