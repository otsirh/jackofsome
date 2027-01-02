import { HALF } from '@jackofsome/kit';
import { stepsOf } from '@jackofsome/pdf';
import { lyingOn } from '@jackofsome/pdf/lying';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { clipTo, covers, moveWithin, overlap, rectFrom, type Cover, type Rect } from '../boxes.ts';
import { drawnOn, lettersAt, lettersOf, type Drawn, type Letter, type Place } from './letters.ts';
import { GAP, isLoose, isSetApart, isShort, mayGoOn, originsIn, read, wholeAround, wholeWithin, withDivided, type Said } from './same.ts';

/** The parts of a pdf.js annotation that say something; its own types say `any`. */
export interface Annotation {
  id?: string;
  subtype?: string;
  annotationFlags?: number;
  /** The file says how to draw it. */
  hasAppearance?: boolean;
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

/** A letter on a page, or an annotation with what it says. For the text, a box hides all of it or nothing. */
export interface Part {
  text: string;
  /** Where it is on the page as the reader sees it. An annotation outside the page has no width or height. */
  rect: Rect;
  /** What a box has to go over to hide all of it. */
  room: Rect;
  isNote: boolean;
  /** It is text on the page, and so also in a picture of the page. Of most annotations there is a mark at most. */
  isShown: boolean;
  /** All of an annotation. A field that is drawn with the letters that it says is a part for each of them, with the `rect` and the `room` of the field. */
  isWhole?: boolean;
  /** Where the letters of an annotation are, if the page has any for it. */
  letters?: Rect[];
  /** Where the drawing of the page has it. */
  drawn?: Drawn[];
}

/** All that is written on a page, also what it does not show. */
export interface Written {
  /** The letters in the order they are read, and then the annotations. */
  parts: Part[];
  /** The same as one text, and which part each character of it comes from. */
  said: Said;
  from: number[];
  /** The same letters by columns, if they come in another order. */
  columns?: Written;
}

export interface PageText {
  /** What the boxes cover, a line at a time: the finished file is searched for it. */
  hidden: string[];
  /** What else to search for, because the boxes were meant for it or because it says the same. */
  besides: string[];
  /** The rest of what can be seen on the page. As a picture it still shows all of it. */
  shown: string;
  /** All of it, covered or not. */
  written: Written;
}

/** From which part of a page a line goes, and before which. */
export type Line = [from: number, to: number];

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
  const isCovered = (part: Part) => isUnder(part, byHand);
  const lines = linesOf(written, isCovered);
  const notes = written.parts.filter((part) => part.isWhole && isCovered(part));
  const found = [...boxes.flatMap(({ says }) => says ?? []).map(tidy), ...lines.map((line) => textIn(written, line)), ...notes.flatMap(textsOf)];
  const { columns } = written;
  const others = [...othersOf(written, lines), ...(columns ? othersOf(columns, linesOf(columns, isCovered)) : [])];
  const shown = [written, ...(columns ? [columns] : [])].map((reading) => shownOf(reading, boxes).join('')).join(`\n${GAP}`);
  // Once each: a field says what it holds in more than one way.
  return { hidden: [...new Set(found)].filter(Boolean), besides: others.map(tidy), shown, written };
}

/** The lines that these letters make up. The number of a note is no part of what it is on. */
export function linesOf({ parts }: Written, isIn: (part: Part) => boolean): Line[] {
  const lines: Line[] = [];
  const isRaised = (letter: number) => /\p{No}/u.test(parts[letter]!.text);
  for (const [index, part] of parts.entries()) {
    if (part.isWhole || !isIn(part)) continue;
    const line = lines.at(-1);
    if (line?.[1] === index && isRaised(index) === isRaised(index - 1) && !part.text.startsWith('\n')) line[1]++;
    else lines.push([index, index + 1]);
  }
  return lines;
}

/** The text is read once the page has been drawn. The steps for that are there then, and nothing has to be unpacked again. */
export async function writtenOn(page: PDFPageProxy): Promise<Written> {
  let places: Promise<Place[]> | undefined;
  const drawn = () => (places ??= stepsOf(page).then((steps) => drawnOn(page, steps)));
  const [letters, byColumns] = (await lettersOf(page, drawn)).map((reading) => reading.map(partOf));
  const asWritten = (parts: Part[]): Written => {
    const texts = parts.map(({ text }) => text);
    return { parts, said: read(texts.join('')), from: originsIn(texts) };
  };
  return { ...asWritten([...letters!, ...await notesOf(page, drawn)]), ...(byColumns && { columns: asWritten(byColumns) }) };
}

/** All that a page says, whether it shows it or not. */
export const allOf = (written: Written): string => [written, written.columns ?? []].flat().map(({ parts }) => parts.map(({ text }) => text).join('')).join(`\n${GAP}`);

const partOf = ({ text, rect, isCutAway, drawn }: Letter): Part => ({ text, rect, room: rect, isNote: false, isShown: !isCutAway, drawn });

const textBetween = ({ parts }: Written, from: number, to: number) => parts.slice(from, to).map(({ text }) => text).join('');

/** What a covered line says, as the finished file is searched for it. */
export const textIn = (written: Written, line: Line): string => tidy(together(textBetween(written, ...line)));

/** And what an annotation says that is covered as a whole. */
export const textsOf = ({ text }: Part): string[] => text.split('\n').map(tidy);

/** Whether one of the boxes hides it. One that only brushes against a field does not, nor one beside its letters. */
export const isUnder = ({ text, rect, isNote, letters }: Part, boxes: Rect[]): boolean => boxes.some((box) => {
  if (!isNote) return covers(box, rect) && !/[\n\f]/.test(text);
  const shared = overlap(box, rect);
  const isOver = shared.width > Math.min(2, rect.width / 2) && shared.height > Math.min(2, rect.height / 2);
  return isOver && (!letters || letters.some((letter) => covers(box, letter)));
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

/** With its divided words in one piece. In front of a capital or a number, the hyphen is mostly one that the word has elsewhere too. */
const undivided = (text: string) => text.replace(/[\p{Pd}−¬]\s*\n[\s\p{Pd}]*(.)/gu, (_, next: string) => (/[\p{Lu}\p{N}]/u.test(next) ? `-${next}` : next));

/**
 * What else the covered letters may be. A box that is a little too wide catches a letter of the next word, and was meant for
 * the rest. And of three letters or less, the word or number that they are a part of is looked for too: the last digits of a
 * number are to be read wherever all of it is. Or they are one word, if a space between them may say nothing. And what is
 * divided at the end of a line here is mostly in one piece elsewhere.
 */
function othersOf(written: Written, lines: Line[]): string[] {
  const { said, from } = written;
  const between = (start: number, stop: number) => (start < stop ? textBetween(written, from[start]!, from[stop - 1]! + 1) : '');
  return lines.flatMap(([first, end], index) => {
    const line = textBetween(written, first, end).trimEnd();
    const [start, stop] = spanOf(written, [first, end]);
    const meant = between(...wholeWithin(said, start, stop)).trim();
    // Without the ending of a name too: "Ann's", or "Ali'nin" in Turkish. And without a sign before it that cannot be read.
    const others = [meant, meant.replace(/['’ʼ]\p{L}{1,4}$/u, ''), meant.replace(/^(?:\ufffd[\ufffd\p{M}]*\s+)+|(?=\s)(?<!\s|\s\ufffd[\ufffd\p{M}]*)(?:\s+\ufffd[\ufffd\p{M}]*)+$/gu, '')];
    if (isShort(line)) others.push(between(...wholeAround(said, start, stop)), ...(isLoose(said.text, start, stop) ? [line.replace(/\s+/g, '')] : []));
    // The line with the whole of a word that is divided at either end of it. Not that word alone: it can be any word of a long text.
    const whole = isShort(line) ? wholeAround(said, start, stop) : [start, stop] as const;
    others.push(undivided(between(...withDivided(said, ...whole))).trim());
    // Where no sign says that a word goes on, only two short lines are put together. In a long text it would be letters by chance.
    const next = lines[index + 1];
    const gap = next && textBetween(written, end, next[0]);
    const after = gap?.includes('\n') && !gap.trim() ? textBetween(written, ...next!).trimEnd() : '';
    if (isShort(line) && isShort(after) && mayGoOn(line, after)) others.push(line + after);
    return others.filter((other) => other !== line).map(together);
  });
}

/** Where a line is in what the page says. A wide space after it is under the box too, but says nothing about it. */
export function spanOf({ said, from }: Written, [first, end]: Line): [from: number, to: number] {
  /** The first character that comes from this letter or a later one. A page has thousands of them, and may have hundreds of boxes. */
  const at = (letter: number) => {
    let [low, high] = [0, from.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (from[middle]! < letter) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const start = at(first);
  return [start, start + said.text.slice(start, at(end)).trimEnd().length];
}

/** Letters that stand in the boxes of a form, or are set apart in another way, as the word they are: "L I" would be two. */
const together = (line: string) => (isShort(line) && isSetApart(line.trim()) ? line.replace(/\s+/g, '') : line);

/** The annotations of a page, also those it does not show: what they say is in the file all the same. */
async function notesOf(page: PDFPageProxy, drawn: () => Promise<Place[]>): Promise<Part[]> {
  const viewport = page.getViewport({ scale: 1 });
  const notes: Annotation[] = await lyingOn(page);
  const isTyped = ({ subtype }: Annotation) => subtype === 'Widget' || subtype === 'FreeText';
  const lettersOfNote = new Map<string, Place[]>();
  // A link shows nothing. For those on a scanned page, its picture would be unpacked for nothing.
  for (const place of notes.some((note) => note.hasAppearance || isTyped(note)) ? await drawn() : []) {
    if (place.note === undefined) continue;
    const own = lettersOfNote.get(place.note);
    if (own) own.push(place);
    else lettersOfNote.set(place.note, [place]);
  }
  return notes.flatMap((annotation) => {
    if (annotation.rect?.length !== 4) return [];
    const [left, bottom, right, top] = annotation.rect as [number, number, number, number];
    const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
    const rect = clipTo(rectFrom({ x: x1, y: y1 }, { x: x2, y: y2 }), viewport);
    const { x, y, width, height } = rect;
    // With what is drawn around a field. A note that the page does not show gets a small box all the same:
    // it goes away with the rest of the page, once that is a picture.
    const room = clipTo(moveWithin({ x: x - 2, y: y - 2, width: width + 4, height: height + 4 }, 0, 0, viewport), viewport);
    const isSeen = ((annotation.annotationFlags ?? 0) & UNSEEN) === 0 && width > 0 && height > 0;
    const lines = annotationTexts(annotation);
    const places = (isSeen && lettersOfNote.get(annotation.id!)) || [];
    const all = { rect, room, isNote: true };
    // A stamp too may be drawn with just what it says, or a line with its length.
    const [spelled, rest] = spelledBy(lines, places);
    const letters: Part[] = spelled.map(({ text, place }) => ({ ...all, isShown: true, text, letters: [place.rect], drawn: [place.drawn!] }));
    // What it shows and does not say is read like the text of the page: the name in a signature, or all that is on a stamp.
    const [shown = []] = letters.length > 0 ? [] : lettersAt(page, places);
    if (shown.length > 0) letters.push({ ...partOf(shown[0]!), text: '\n', drawn: [] }, ...shown.map(partOf));
    if (rest.length === 0) return letters;
    // One under the other, as the check has them, because a name may run on from one field to the next.
    const text = rest.map((line) => `\n${line}`).join('');
    // What a field says is what it shows, if in other words. What a stamp says besides may be about anything.
    const isShown = isSeen && isTyped(annotation);
    const whole: Part = { ...all, isShown, text, isWhole: true };
    if (isShown && places.length > 0) Object.assign(whole, { letters: places.map(({ rect }) => rect), drawn: letters.length > 0 ? [] : places.map(({ drawn }) => drawn!) });
    return [...letters, whole];
  });
}

/**
 * The lines of a field that it is drawn with, a character at a time and with the place of each, and those that it only says:
 * who wrote it, or what is chosen, in other words. Whoever covers a part of what is filled in leaves the rest to be read.
 */
function spelledBy(lines: string[], places: Place[]): [spelled: { text: string; place: Place }[], rest: string[]] {
  const drawn = places.map(({ text }) => text).join('');
  const plain = lines.map((line) => line.replace(/\s+/g, ''));
  for (let from = 0; drawn && from < lines.length; from++) {
    let [to, said] = [from, ''];
    while (to < lines.length && said !== drawn && drawn.startsWith(said)) said += plain[to++];
    if (said !== drawn) continue;
    const left = [...places];
    let place = left[0]!;
    const spelled = lines.slice(from, to).flatMap((line) => Array.from(line.trim(), (char, index) => {
      if (char.trim()) place = left.shift()!;
      return { text: index === 0 ? `\n${char}` : char, place };
    }));
    // It has the same once more, as pdf.js reads it from the drawing.
    return [spelled, lines.filter((_, index) => (index < from || index >= to) && !drawn.includes(plain[index]!))];
  }
  return [[], lines];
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

const NOT_IN_WORD = String.raw`(?:[^\p{L}\p{M}\p{N}\p{Cs}\ufffd]|${HALF})`;
/** What is no letter and no digit, at either end. */
const AT_EDGES = new RegExp(String.raw`^(?:[^\p{L}\p{N}\ufffd]|\u0640)+|(?<!${NOT_IN_WORD})${NOT_IN_WORD}+$`, 'gu');

/**
 * Without what the edge of a box catches by chance: the spaces and punctuation at the ends, and the line that Arabic draws its
 * words out with. A mark over or after a letter is a part of it.
 */
export function tidy(text: string): string {
  return text.replace(/\v/g, '').replace(/\s+/g, ' ').replace(AT_EDGES, '');
}
