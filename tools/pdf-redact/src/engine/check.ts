import { HALF } from '@jackofsome/kit';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { allOf, annotationTexts, tidy, writtenOn, type Annotation } from './hidden.ts';
import { textOn, type Summary } from './letters.ts';
import { isSought, keyOf, read, says, UNREAD } from './same.ts';
import { outOfSight, type Closed, type Open } from './unseen.ts';

/** A text from under the boxes that the finished file still holds. */
export interface Leftover {
  text: string;
  /** Zero-based pages that say it. None: it is in the file, but not in the text of a page. */
  pages: number[];
}

export interface Checked {
  leftovers: Leftover[];
  /** Zero-based pages with letters that could not be read. Something may be there that was not found. */
  unreadOn: number[];
  /** What the file has that could not be looked into at all. */
  closed: Closed[];
}

/**
 * Looks in the finished file for what was under the boxes. `doc` is that file, opened again the way
 * a reader would open it. Every page in `redacted` has to be a picture by now, with no text at all:
 * there it has what each of them still showed outside its boxes, which the picture shows too.
 * There and on the other pages the same words may be written once more, and then the person should know.
 *
 * `drawn` sums up what each of the other pages draws. pdf.js does not read all of that: not the name in a signature, nor a
 * line that the edge of the page goes through. Where it has read less than is drawn, the drawing itself is read. That takes
 * longer, as all the pictures of the page have to be unpacked for it.
 */
export async function check(
  bytes: Uint8Array, doc: PDFDocumentProxy, hidden: string[], redacted: ReadonlyMap<number, string>, open: Open, drawn: ReadonlyMap<number, Summary> = new Map(),
): Promise<Checked> {
  const terms = termsOf(hidden);
  const pages = new Map<string, number[]>();
  const unreadOn: number[] = [];
  for (let index = 0; index < doc.numPages; index++) {
    const page = await doc.getPage(index + 1);
    // In the same way as the text under the boxes was read.
    const { text, count } = await textOn(page);
    const annotations: Annotation[] = await page.getAnnotations({ intent: 'any' });
    let written = [text, ...annotations.flatMap(annotationTexts)].join('\n');
    const shown = redacted.get(index);
    if (shown !== undefined) {
      if (written.trim() !== '' || annotations.length > 0) throw new Error(`Page ${index + 1} was not left as a picture only`);
      written = shown;
    } else if (drawn.has(index) && !isAllRead(drawn.get(index)!, count, annotations)) {
      written = allOf(await writtenOn(page));
    }
    page.cleanup();
    if (written.includes(UNREAD)) unreadOn.push(index);
    const said = read(written);
    for (const text of terms) if (says(said, text)) pages.set(text, [...(pages.get(text) ?? []), index]);
  }

  const { found, closed } = await outOfSight(bytes, terms.filter((text) => !pages.has(text)), open);
  const left = terms.filter((text) => pages.has(text) || found.has(text));
  return { leftovers: left.map((text) => ({ text, pages: pages.get(text) ?? [] })), unreadOn, closed };
}

/** Whether so many letters of a page, and what its notes say of themselves, are all that it draws. */
const isAllRead = ({ count, notes }: Summary, read: number, annotations: Annotation[]): boolean =>
  read >= count && [...notes].every(([id, shown]) => annotations.some((note) => note.id === id && annotationTexts(note).join('').replace(/\s+/g, '').includes(shown)));

/** What is no letter and no digit, as much of it as there is in a row. */
const BETWEEN_WORDS = new RegExp(String.raw`(?:[^\p{L}\p{N}\p{Cs}\ufffd]|${HALF})+`, 'gu');

/**
 * Whether the name of the file says what was under the boxes. A statement is often named after its
 * account and a contract after its person, and the name goes wherever the file goes.
 */
export function named(fileName: string, hidden: string[]): boolean {
  // A name is written with whatever its program allows between the words, and often without the marks of its letters.
  const plain = (text: string) => read(text).text.replace(/\p{M}/gu, '').replace(BETWEEN_WORDS, ' ').trim();
  const name = fileName.replace(/\.pdf$/i, '');
  const [asWritten, bare] = [read(name), read(plain(name))];
  // With nothing between its parts, the day of a date would be a number of its own.
  return termsOf(hidden).some((text) => says(/^\p{Nd}{1,3}$/u.test(text) ? asWritten : bare, plain(text)));
}

/** What was under the boxes, by what it means that it was not found. The person has to know which of it they have to look for. */
export function sought(hidden: string[]): { searched: string[]; tooShort: string[]; unread: string[] } {
  const known = hidden.filter((text) => !text.includes(UNREAD));
  return {
    searched: known.filter(isSought),
    tooShort: known.filter((text) => !isSought(text)),
    unread: hidden.filter((text) => text.includes(UNREAD)),
  };
}

/** What to look for: each line from under the boxes, and the long numbers in it on their own. */
function termsOf(hidden: string[]): string[] {
  const terms = new Map<string, string>();
  const add = (text: string) => {
    const key = keyOf(text);
    if (!terms.has(key)) terms.set(key, text);
  };
  for (const line of hidden.filter(isSought)) {
    add(line);
    // A long number or an address for mail says whose the document is wherever it stands, also when
    // the box took more of the line with it. A number may be written in groups.
    for (const number of line.match(/\p{N}(?:[ .\-/]?\p{N})+/gu) ?? []) if (number.replace(/[^\p{N}\p{Cs}]/gu, '').length >= 6) add(number);
    for (const word of line.split(' ')) if (word.includes('@')) add(tidy(word));
  }
  return [...terms.values()];
}
