import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { clipTo, covers, overlap, rectFrom, type Cover, type Rect } from '../boxes.ts';
import { lettersOf } from './letters.ts';
import { GAP, isLoose, isSetApart, isShort, originsIn, read, wholeAround, wholeWithin } from './same.ts';

/** The parts of a pdf.js annotation that say something; its own types say `any`. */
interface Annotation {
  subtype?: string;
  annotationFlags?: number;
  rect?: number[];
  fieldValue?: string | string[] | null;
  /** A field that is only ticked or not. */
  checkBox?: boolean;
  radioButton?: boolean;
  options?: { exportValue: string | null; displayValue: string | null }[];
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
  textContent?: string[];
  unsafeUrl?: string;
}

/** Flags that keep an annotation off the screen: one hides it, the other leaves it for print. */
const UNSEEN = 0x02 | 0x20;

/** An annotation with what it says, and where it is on the page as the reader sees it. */
interface Note {
  texts: string[];
  /** Of no width or height, if it lies outside the page. */
  rect: Rect;
  /** It is text on the page, and so also in a picture of the page. Of any other there is a mark at most. */
  drawn: boolean;
}

export interface PageText {
  /** What the boxes cover, a line at a time: the finished file is searched for it. */
  hidden: string[];
  /** What else to search for, because the boxes were meant for it or because it says the same. */
  besides: string[];
  /** The rest of what can be seen on the page. As a picture it still shows all of it. */
  shown: string;
}

/**
 * The text of a page, apart by whether a box covers it. Besides the text of the page itself, also
 * what a form field or a note says. A scanned page has no text to find, only a picture of it.
 *
 * A box that was put over a text that is known covers just that. Read from under it, a name that goes
 * on to the next line would be two words, and the check would then look for each of them on its own.
 */
export async function textOf(page: PDFPageProxy, boxes: Cover[]): Promise<PageText> {
  const byHand = ({ says }: Cover) => says === undefined;
  const found = boxes.flatMap(({ says }) => says ?? []);
  const letters = await lettersOf(page);
  const written = letters.map(({ text }) => text);
  /** Of each covered line, from which letter it goes and before which. The number of a note is no part of what it is on. */
  const lines: [from: number, to: number][] = [];
  const isRaised = (letter: number) => /\p{No}/u.test(written[letter]!);
  let shown = '';
  for (const [index, { text, rect, isCutAway }] of letters.entries()) {
    const over = /[\n\f]/.test(text) ? [] : boxes.filter((box) => covers(box, rect));
    if (over.some(byHand)) {
      const line = lines.at(-1);
      if (line?.[1] === index && isRaised(index) === isRaised(index - 1)) {
        line[1]++;
      } else {
        lines.push([index, index + 1]);
        shown += GAP;
      }
    } else {
      shown += over.length > 0 || isCutAway ? GAP : text;
    }
  }
  found.push(...lines.map((line) => together(written.slice(...line).join(''))));
  const besides = othersOf(written, lines);

  for (const { texts, rect, drawn } of await notesOf(page)) {
    // A box that only brushes against a field hides none of it.
    const over = boxes.filter((box) => {
      const shared = overlap(box, rect);
      return shared.width > Math.min(2, rect.width / 2) && shared.height > Math.min(2, rect.height / 2);
    });
    if (over.some(byHand)) found.push(...texts);
    // As on a page that has no boxes, where a name may run on from one field to the next.
    shown += over.length === 0 && drawn ? `\n${texts.join('\n')}` : GAP;
  }
  // Once each: a field says what it holds in more than one way.
  return { hidden: [...new Set(found.map(tidy))].filter(Boolean), besides: besides.map(tidy), shown };
}

/**
 * What else the covered letters may be. A box that is a little too wide catches a letter of the next word, and was meant for
 * the rest. And of three letters or less, the word or number that they are a part of is looked for too: the last digits of a
 * number are to be read wherever all of it is. Or they are one word, if a space between them may say nothing.
 */
function othersOf(letters: string[], lines: [from: number, to: number][]): string[] {
  const said = read(letters.join(''));
  const from = originsIn(letters);
  const at = (letter: number) => {
    const found = from.findIndex((origin) => origin >= letter);
    return found < 0 ? from.length : found;
  };
  const between = (start: number, stop: number) => (start < stop ? letters.slice(from[start], from[stop - 1]! + 1).join('') : '');
  return lines.flatMap(([first, end]) => {
    // A wide space after it is under the box too, but says nothing about it.
    const line = letters.slice(first, end).join('').trimEnd();
    const start = at(first);
    const stop = start + said.text.slice(start, at(end)).trimEnd().length;
    const meant = between(...wholeWithin(said, start, stop)).trim();
    // Without the ending of a name too: "Ann's", or "Ali'nin" in Turkish. And without a sign before it that cannot be read.
    const others = [meant, meant.replace(/['’ʼ]\p{L}{1,4}$/u, ''), meant.replace(/^(?:\ufffd[\ufffd\p{M}]*\s+)+|(?:\s+\ufffd[\ufffd\p{M}]*)+$/gu, '')];
    if (isShort(line)) others.push(between(...wholeAround(said, start, stop)), ...(isLoose(said.text, start, stop) ? [line.replace(/\s+/g, '')] : []));
    return others.filter((other) => other !== line).map(together);
  });
}

/** Letters that stand in the boxes of a form, or are set apart in another way, as the word they are: "L I" would be two. */
const together = (line: string) => (isShort(line) && isSetApart(line.trim()) ? line.replace(/\s+/g, '') : line);

/** The annotations of a page, also those it does not show: what they say is in the file all the same. */
export async function notesOf(page: PDFPageProxy): Promise<Note[]> {
  const viewport = page.getViewport({ scale: 1 });
  return ((await page.getAnnotations({ intent: 'any' })) as Annotation[]).flatMap((annotation) => {
    if (annotation.rect?.length !== 4) return [];
    const [left, bottom, right, top] = annotation.rect as [number, number, number, number];
    const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
    const rect = clipTo(rectFrom({ x: x1, y: y1 }, { x: x2, y: y2 }), viewport);
    const isText = annotation.subtype === 'Widget' || annotation.subtype === 'FreeText';
    const isSeen = ((annotation.annotationFlags ?? 0) & UNSEEN) === 0 && rect.width > 0 && rect.height > 0;
    return { texts: annotationTexts(annotation), rect, drawn: isText && isSeen };
  });
}

/** What programs call a box that is ticked, and one that is not. */
const TICKED = /^(?:Off|On|Yes|\d{1,3})$/;

/** What an annotation says: a note and who wrote it, a typed text, what a form field holds, where a link leads. A line at a time. */
export function annotationTexts({ subtype, fieldValue, checkBox, radioButton, options, contentsObj, titleObj, textContent, unsafeUrl }: Annotation): string[] {
  const values = [fieldValue ?? []].flat().filter((value) => !((checkBox || radioButton) && TICKED.test(value)));
  const shown = (options ?? []).filter((option) => values.includes(option.exportValue ?? '')).map((option) => option.displayValue);
  // In a form field the title is the name of the field, not of a person.
  const author = subtype === 'Widget' ? undefined : titleObj?.str;
  return [...values, ...shown, contentsObj?.str, author, ...(textContent ?? []), unsafeUrl && spelledOut(unsafeUrl)]
    .filter((text): text is string => typeof text === 'string')
    .flatMap((text) => text.split(/[\r\n]+/));
}

/** An address is written in signs that most of the letters in the world are not among: "%D0%98" is "И". */
export function spelledOut(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address; // It has a "%" that stands for itself.
  }
}

/**
 * Without what the edge of a box catches by chance: the spaces and punctuation at the ends, and the line that Arabic draws its
 * words out with. A mark over or after a letter is a part of it.
 */
export function tidy(text: string): string {
  return text.replace(/\v/g, '').replace(/\s+/g, ' ').replace(/^(?:[^\p{L}\p{N}\ufffd]|\u0640)+|[^\p{L}\p{M}\p{N}\ufffd]+$/gu, '');
}
