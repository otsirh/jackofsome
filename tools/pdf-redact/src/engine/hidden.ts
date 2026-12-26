import { lyingOn } from '@jackofsome/pdf/lying';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { clipTo, covers, moveWithin, overlap, rectFrom, type Cover, type Rect } from '../boxes.ts';
import { lettersOf } from './letters.ts';
import { GAP, isLoose, isSetApart, isShort, originsIn, read, wholeAround, wholeWithin, type Said } from './same.ts';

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

/** A letter on a page, or an annotation with what it says. A box hides all of it or nothing. */
export interface Part {
  text: string;
  /** Where it is on the page as the reader sees it. An annotation outside the page has no width or height. */
  rect: Rect;
  /** What a box has to go over to hide all of it. */
  room: Rect;
  isNote: boolean;
  /** It is text on the page, and so also in a picture of the page. Of most annotations there is a mark at most. */
  isShown: boolean;
}

/** All that is written on a page, also what it does not show. */
export interface Written {
  /** The letters in the order they are read, and then the annotations. */
  parts: Part[];
  /** The same as one text, and which part each character of it comes from. */
  said: Said;
  from: number[];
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
  const written = await writtenOn(page);
  const byHand = boxes.filter(({ says }) => says === undefined);
  const found = boxes.flatMap(({ says }) => says ?? []);
  /** Of each covered line, from which letter it goes and before which. The number of a note is no part of what it is on. */
  const lines: [from: number, to: number][] = [];
  const isRaised = (letter: number) => /\p{No}/u.test(written.parts[letter]!.text);
  const notes: string[] = [];
  for (const [index, part] of written.parts.entries()) {
    if (!isUnder(part, byHand)) continue;
    const line = lines.at(-1);
    if (part.isNote) notes.push(...part.text.split('\n'));
    else if (line?.[1] === index && isRaised(index) === isRaised(index - 1)) line[1]++;
    else lines.push([index, index + 1]);
  }
  found.push(...lines.map((line) => together(textBetween(written, ...line))), ...notes);
  // Once each: a field says what it holds in more than one way.
  return { hidden: [...new Set(found.map(tidy))].filter(Boolean), besides: othersOf(written, lines).map(tidy), shown: shownOf(written, boxes).join('') };
}

export async function writtenOn(page: PDFPageProxy): Promise<Written> {
  const letters = (await lettersOf(page)).map(({ text, rect, isCutAway }) => ({ text, rect, room: rect, isNote: false, isShown: !isCutAway }));
  const parts = [...letters, ...await notesOf(page)];
  const texts = parts.map(({ text }) => text);
  return { parts, said: read(texts.join('')), from: originsIn(texts) };
}

const textBetween = ({ parts }: Written, from: number, to: number) => parts.slice(from, to).map(({ text }) => text).join('');

/** Whether one of the boxes hides it. One that only brushes against a field does not. */
export const isUnder = ({ text, rect, isNote }: Part, boxes: Rect[]): boolean => boxes.some((box) => {
  if (!isNote) return covers(box, rect) && !/[\n\f]/.test(text);
  const shared = overlap(box, rect);
  return shared.width > Math.min(2, rect.width / 2) && shared.height > Math.min(2, rect.height / 2);
});

/** Where a number may go on after a space, a point or a line: at the 4 and at the first 1 of "14 482 113". */
const GROUP = /(?<=\d\D)\d/g;

/**
 * What can still be seen of each part of a page with these boxes on it: its text, or a gap. The check reads the page like
 * this, and so does the button that covers what was found. If each read it in a way of its own, the one would find what
 * the other does not.
 *
 * What a box leaves of a number is not that number any more, so each group in it counts by itself: once the first 482 of
 * "482 113 482" is covered, the last one is a number of its own.
 */
export function shownOf({ parts, said, from }: Written, boxes: Rect[]): string[] {
  const shown = parts.map((part) => (part.isShown && !isUnder(part, boxes) ? part.text : GAP));
  let [end, isCut] = [0, false];
  for (const { index } of said.text.matchAll(GROUP)) {
    // Once for each number: a table can be one of thousands of groups.
    if (index >= end) {
      const [first, last] = wholeAround(said, index, index);
      // Digits that all stand apart, as in the boxes of a form, are no groups.
      isCut = /\d\d/.test(said.text.slice(first, last)) && shown.slice(from[first], from[last - 1]! + 1).includes(GAP);
      end = last;
    }
    const part = from[index]!;
    if (isCut && shown[part] !== GAP) shown[part] = `\v${shown[part]}`;
  }
  // One gap for all that is covered in one go.
  return shown.map((text, index) => (text === GAP && shown[index - 1] === GAP ? '' : text));
}

/**
 * What else the covered letters may be. A box that is a little too wide catches a letter of the next word, and was meant for
 * the rest. And of three letters or less, the word or number that they are a part of is looked for too: the last digits of a
 * number are to be read wherever all of it is. Or they are one word, if a space between them may say nothing.
 */
function othersOf(written: Written, lines: [from: number, to: number][]): string[] {
  const { said, from } = written;
  const at = (letter: number) => {
    const found = from.findIndex((origin) => origin >= letter);
    return found < 0 ? from.length : found;
  };
  const between = (start: number, stop: number) => (start < stop ? textBetween(written, from[start]!, from[stop - 1]! + 1) : '');
  return lines.flatMap(([first, end]) => {
    // A wide space after it is under the box too, but says nothing about it.
    const line = textBetween(written, first, end).trimEnd();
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
async function notesOf(page: PDFPageProxy): Promise<Part[]> {
  const viewport = page.getViewport({ scale: 1 });
  return (await lyingOn(page)).flatMap((annotation: Annotation) => {
    if (annotation.rect?.length !== 4) return [];
    const [left, bottom, right, top] = annotation.rect as [number, number, number, number];
    const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
    const rect = clipTo(rectFrom({ x: x1, y: y1 }, { x: x2, y: y2 }), viewport);
    const { x, y, width, height } = rect;
    // With what is drawn around a field. A note that the page does not show gets a small box all the same:
    // it goes away with the rest of the page, once that is a picture.
    const room = clipTo(moveWithin({ x: x - 2, y: y - 2, width: width + 4, height: height + 4 }, 0, 0, viewport), viewport);
    const isText = annotation.subtype === 'Widget' || annotation.subtype === 'FreeText';
    const isSeen = ((annotation.annotationFlags ?? 0) & UNSEEN) === 0 && width > 0 && height > 0;
    // One under the other, as the check has them, because a name may run on from one field to the next.
    const text = annotationTexts(annotation).map((line) => `\n${line}`).join('');
    return text ? { text, rect, room, isNote: true, isShown: isText && isSeen } : [];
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
