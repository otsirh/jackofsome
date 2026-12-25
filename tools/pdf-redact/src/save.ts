import { openDocument } from '@handy/pdf';
import type { Box } from './boxes.ts';
import { check, named, type Leftover } from './engine/check.ts';
import { textOf } from './engine/hidden.ts';
import { redact, type Picture } from './engine/redact.ts';
import { repeatsOf } from './engine/repeats.ts';
import type { OpenedPdf } from './open.ts';
import { pictureOf } from './render.ts';

export { CanvasLimitError } from '@handy/image';
export { UnreadablePagesError } from './engine/redact.ts';
export { ReadBackError } from './engine/pixels.ts';

export interface Saved {
  bytes: Uint8Array;
  /** How many pages became pictures. */
  pictures: number;
  /** What was under the boxes: the finished file was searched for it. */
  hidden: string[];
  /** And where it was found. */
  leftovers: Leftover[];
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

/** The new file, already checked: with a picture in place of every page that has a box. */
export async function save(pdf: OpenedPdf, boxes: Box[], progress: (now: Progress) => void): Promise<Saved> {
  const byPage = new Map<number, Box[]>();
  for (const box of boxes) byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);

  const pictures = new Map<number, Picture>();
  const hidden = new Set<string>();
  const shown = new Map<number, string>();
  for (const [index, own] of byPage) {
    progress({ page: pictures.size + 1, pages: byPage.size });
    const page = await pdf.doc.getPage(index + 1);
    const text = await textOf(page, own);
    text.hidden.forEach((line) => hidden.add(line));
    shown.set(index, text.shown);
    pictures.set(index, await pictureOf(page, own));
    // pdf.js keeps what it decoded for a page until it is told to let go. A page on screen stays as it is.
    page.cleanup();
  }

  const bytes = await redact({ bytes: pdf.bytes, locked: pdf.locked, password: pdf.password, pages: pdf.refs }, pictures);
  progress('checking');
  // Opened the way anyone who gets the file will open it.
  const { doc, close } = await openDocument(bytes);
  try {
    const leftovers = await check(bytes, doc, [...hidden], shown);
    return { bytes, pictures: pictures.size, hidden: [...hidden], leftovers, named: named(pdf.fileName, [...hidden]) };
  } finally {
    close();
  }
}

/** Boxes over what the check has found, on every page where it is still to be read. */
export async function coverLeftovers(pdf: OpenedPdf, leftovers: Leftover[], boxes: Box[], progress: (now: PageOf) => void): Promise<Box[]> {
  const texts = leftovers.map(({ text }) => text);
  const pages = [...new Set(leftovers.flatMap((leftover) => leftover.pages))];
  const added: Box[] = [];
  for (const [index, number] of pages.entries()) {
    progress({ page: index + 1, pages: pages.length });
    const page = await pdf.doc.getPage(number + 1);
    const repeats = await repeatsOf(page, texts, boxes.filter((box) => box.page === number));
    added.push(...repeats.map((repeat) => ({ ...repeat, id: crypto.randomUUID(), page: number })));
    page.cleanup();
  }
  return added;
}
