import { openDocument } from '@jackofsome/pdf';
import type { Box } from './boxes.ts';
import { check, named, sought, type Checked, type Leftover } from './engine/check.ts';
import { textOf } from './engine/hidden.ts';
import { alsoPictures, loadOriginal, redact, type Picture } from './engine/redact.ts';
import { repeatsOn, uncovered, type Repeat } from './engine/repeats.ts';
import type { OpenedPdf } from './open.ts';
import { pictureOf } from './render.ts';

export { CanvasLimitError } from '@jackofsome/image';
export { UnreadablePagesError } from './engine/redact.ts';
export { UndrawnError } from './drawing.ts';

export interface Saved extends Checked {
  bytes: Uint8Array;
  /** How many pages with boxes became pictures. */
  pictures: number;
  /** How many others had to, because what is under the boxes was in them too, out of sight. */
  alsoPictures: number;
  /** What was under the boxes, and the finished file was searched for it. */
  searched: string[];
  /** What was under them too, but is so short that it was not. */
  tooShort: string[];
  /** What has letters in it that could not be read, so it may be there all the same. */
  unread: string[];
  /** The name of the original says it too, so the new file must not be called after it. */
  named: boolean;
}

/** Which page of how many is being worked on. */
export interface PageOf {
  page: number;
  pages: number;
}

/** The page that is being drawn, and then the look through the finished file. */
export type Progress = PageOf | 'checking';

/** The new file, already checked: with a picture in place of every page that has a box, or that hides what is under one. */
export async function save(pdf: OpenedPdf, boxes: Box[], progress: (now: Progress) => void): Promise<Saved> {
  const byPage = groupByPage(boxes);

  progress({ page: 1, pages: byPage.size });
  const original = await loadOriginal({ bytes: pdf.bytes, password: pdf.password, pages: pdf.refs });
  const others = await alsoPictures(original, pdf.doc, byPage);

  const pictures = new Map<number, Picture>();
  const hidden = new Set<string>();
  const besides = new Set<string>();
  const shown = new Map<number, string>();
  for (const index of [...byPage.keys(), ...others]) {
    progress({ page: pictures.size + 1, pages: byPage.size + others.length });
    const own = byPage.get(index) ?? [];
    const page = await pdf.doc.getPage(index + 1);
    // The picture first. A page that cannot be drawn often cannot be read either, and only this says which page it is.
    pictures.set(index, await pictureOf(page, own));
    const text = await textOf(page, own);
    text.hidden.forEach((line) => hidden.add(line));
    text.besides.forEach((word) => besides.add(word));
    shown.set(index, text.shown);
    // pdf.js keeps what it decoded for a page until it is told to let go. A page on screen stays as it is.
    page.cleanup();
  }

  const bytes = await redact(original, pictures);
  progress('checking');
  // Opened the way anyone who gets the file will open it.
  const { doc, close } = await openDocument(bytes);
  try {
    const texts = [...hidden, ...besides];
    const checked = await check(bytes, doc, texts, shown, openDocument);
    return { ...checked, bytes, pictures: byPage.size, alsoPictures: others.length, ...sought([...hidden]), named: named(pdf.fileName, texts) };
  } finally {
    close();
  }
}

/**
 * Boxes over what the check has found: all that there are for it, and which of them a list of boxes lacks. Finding the
 * places takes a while, and boxes come and go meanwhile, as they do later on with undo and redo.
 *
 * `made` are the boxes that the file was made with. Where a text could be read in spite of them, the check has named the
 * page. The places that were under them are looked for as well: once a box is gone, the text there can be read again.
 */
export async function coverLeftovers(pdf: Pick<OpenedPdf, 'doc'>, leftovers: Leftover[], made: Box[], progress: (now: PageOf) => void) {
  const madeByPage = groupByPage(made);
  const numbers = [...new Set([...leftovers.flatMap(({ pages }) => pages), ...madeByPage.keys()])];
  const found = new Map<number, Repeat<Box>[]>();
  for (const [index, number] of numbers.entries()) {
    progress({ page: index + 1, pages: numbers.length });
    const page = await pdf.doc.getPage(number + 1);
    const own = madeByPage.get(number) ?? [];
    const here = leftovers.filter(({ pages }) => pages.includes(number)).map(({ text }) => text);
    const repeats = await repeatsOn(page, own.length > 0 ? leftovers.map(({ text }) => text) : here);
    // Of a number that is covered in part, the rest may have been left to be seen.
    const isMeant = (repeat: Repeat) => here.includes(repeat.text) || uncovered([repeat], own).length === 0;
    found.set(number, repeats.filter(isMeant).map((repeat) => ({
      ...repeat, boxes: repeat.boxes.map((box) => ({ ...box, id: crypto.randomUUID(), page: number })),
    })));
    page.cleanup();
  }
  const missingFrom = (boxes: Box[]): Box[] => {
    const byPage = groupByPage(boxes);
    return [...found].flatMap(([page, repeats]) => uncovered(repeats, byPage.get(page) ?? []));
  };
  return { all: [...found.values()].flat().flatMap(({ boxes }) => boxes), missingFrom };
}

function groupByPage(boxes: Box[]): Map<number, Box[]> {
  const byPage = new Map<number, Box[]>();
  for (const box of boxes) byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);
  return byPage;
}
