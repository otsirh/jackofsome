import { openDocument, OpenError } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Size } from './boxes.ts';
import type { PageRef } from './engine/redact.ts';

export interface OpenedPdf {
  fileName: string;
  /** The untouched original. The new file is made from it, not from what is on screen. */
  bytes: Uint8Array;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  doc: PDFDocumentProxy;
  /** Each page as it is shown, in points. */
  pages: Size[];
  /** And which object of the file it is: the new file is made by another reader, which has to find the same pages. */
  refs: PageRef[];
  /** It carries digital signatures, which do not hold for a file that was changed. */
  digitallySigned: boolean;
  close: () => void;
}

export async function openPdf(file: File, typed = ''): Promise<OpenedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { doc, password, close } = await openDocument(bytes, typed);
  try {
    const pages: Size[] = [];
    const refs: PageRef[] = [];
    for (let index = 0; index < doc.numPages; index++) {
      const page = await doc.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      pages.push({ width, height });
      refs.push(page.ref);
    }
    const signatures = await doc.getSignatures();
    return { fileName: file.name, bytes, password, doc, pages, refs, digitallySigned: Boolean(signatures?.length), close };
  } catch (error) {
    close();
    throw new OpenError('invalid', { cause: error });
  }
}
