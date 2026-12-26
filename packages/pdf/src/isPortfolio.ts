import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Whether the file is what Acrobat calls a portfolio: documents of any kind are attached to it, and its own page only says
 * that a reader is needed that lists them. Then the page is not what the person has come with.
 */
export async function isPortfolio(doc: PDFDocumentProxy): Promise<boolean> {
  const { info } = await doc.getMetadata();
  return Boolean((info as { IsCollectionPresent?: boolean }).IsCollectionPresent);
}
