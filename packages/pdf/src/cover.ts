import type { PDFDocument } from '@cantoo/pdf-lib';
import { untilHere } from '@jackofsome/kit';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * What a file is if its own page is only a cover. A portfolio, as Acrobat calls it, has documents of any kind attached to it,
 * and its page says that a reader is needed that lists them. A wrapper has a single one, which only certain people or programs
 * can open, and its page says that to everybody else.
 */
export type Cover = 'portfolio' | 'wrapper';

/**
 * Null if the pages are what the person has come with. pdf.js does not tell what an attached file is to the document, so for
 * that `read` gives back what pdf-lib has read, if it could. It is only asked if there is a cover.
 */
export async function coverOf(doc: PDFDocumentProxy, read: () => PDFDocument | null | Promise<PDFDocument | null>, givenUp?: AbortSignal): Promise<Cover | null> {
  const { info } = await doc.getMetadata();
  if (!(info as { IsCollectionPresent?: boolean }).IsCollectionPresent) return null;
  const { isWrapper } = await untilHere(() => import('./copy/attached.ts'), givenUp);
  const file = await read();
  return file && isWrapper(file) ? 'wrapper' : 'portfolio';
}
