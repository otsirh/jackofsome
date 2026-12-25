import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { clipTo, covers, overlap, rectFrom, type Cover, type Rect } from '../boxes.ts';
import { lettersOf } from './letters.ts';

/** The parts of a pdf.js annotation that say something; its own types say `any`. */
interface Annotation {
  subtype?: string;
  annotationFlags?: number;
  rect?: number[];
  fieldValue?: string | string[] | null;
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
  /** The rest of what the page says. As a picture it still shows all of it. */
  shown: string;
}

/** Stands where covered text was taken out, so that what was on either side of it does not read as one word. */
const GAP = '\0';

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
  let shown = '';
  let line = '';
  const endLine = () => {
    if (line) shown += GAP;
    found.push(line);
    line = '';
  };

  for (const { text, rect } of await lettersOf(page)) {
    const over = text === '\n' ? [] : boxes.filter((box) => covers(box, rect));
    if (over.some(byHand)) {
      line += text;
    } else {
      endLine();
      shown += over.length > 0 ? GAP : text;
    }
  }
  endLine();

  for (const { texts, rect, drawn } of await notesOf(page)) {
    // A box that only brushes against a field hides none of it.
    const over = boxes.filter((box) => {
      const shared = overlap(box, rect);
      return shared.width > Math.min(2, rect.width / 2) && shared.height > Math.min(2, rect.height / 2);
    });
    if (over.some(byHand)) found.push(...texts);
    else if (over.length === 0 && drawn) shown += GAP + texts.join(GAP);
  }
  // Once each: a field says what it holds in more than one way.
  return { hidden: [...new Set(found.map(tidy))].filter(Boolean), shown };
}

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

/** What an annotation says: a note and who wrote it, a typed text, what a form field holds, where a link leads. A line at a time. */
export function annotationTexts({ subtype, fieldValue, options, contentsObj, titleObj, textContent, unsafeUrl }: Annotation): string[] {
  const values = [fieldValue ?? []].flat();
  const shown = (options ?? []).filter((option) => values.includes(option.exportValue ?? '')).map((option) => option.displayValue);
  // In a form field the title is the name of the field, not of a person.
  const author = subtype === 'Widget' ? undefined : titleObj?.str;
  return [...values, ...shown, contentsObj?.str, author, ...(textContent ?? []), unsafeUrl]
    .filter((text): text is string => typeof text === 'string')
    .flatMap((text) => text.split(/[\r\n]+/));
}

/** Without what the edge of a box catches by chance: the spaces and punctuation at the ends. A mark over or after a letter is a part of it. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
}
