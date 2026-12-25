import { openDocument } from '@handy/pdf';
import type { Box, Rect } from './boxes.ts';
import { check, named, type Leftover } from './engine/check.ts';
import { textOf, type Measure } from './engine/hidden.ts';
import { redact, type Picture } from './engine/redact.ts';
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

/** Which page of how many is being drawn, and then the look through the finished file. */
export type Progress = { page: number; pages: number } | 'checking';

/** The new file, already checked: with a picture in place of every page that has a box. */
export async function save(pdf: OpenedPdf, boxes: Box[], progress: (now: Progress) => void): Promise<Saved> {
  const byPage = new Map<number, Rect[]>();
  for (const box of boxes) byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);

  const context = document.createElement('canvas').getContext('2d')!;
  const measure: Measure = (text, family) => {
    context.font = `100px ${family}`;
    return context.measureText(text).width;
  };

  const pictures = new Map<number, Picture>();
  const hidden = new Set<string>();
  const shown = new Map<number, string>();
  for (const [index, rects] of byPage) {
    progress({ page: pictures.size + 1, pages: byPage.size });
    const page = await pdf.doc.getPage(index + 1);
    const text = await textOf(page, rects, measure);
    text.hidden.forEach((line) => hidden.add(line));
    shown.set(index, text.shown);
    pictures.set(index, await pictureOf(page, rects));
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
