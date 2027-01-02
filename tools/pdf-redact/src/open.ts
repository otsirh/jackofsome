import { untilHere } from '@jackofsome/kit';
import { checkSaving, coverOf, OpenError, openFile, orTooLarge, whyNotOpened, type Cover, type PageRef } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Size } from './boxes.ts';

export interface OpenedPdf {
  fileName: string;
  /** The original, mended only where nobody could show it. The new file is made from it, not from what is on screen. */
  bytes: Uint8Array;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  doc: PDFDocumentProxy;
  /** Each page as it is shown, in points. */
  pages: Size[];
  /** And which object of the file it is: the new file is made by another reader, which has to find the same pages. */
  refs: PageRef[];
  /** Some of its pages are missing. Nobody has seen them, and nothing of them gets into the new file. */
  lacksPages: boolean;
  /** It carries digital signatures, which do not hold for a file that was changed. */
  digitallySigned: boolean;
  /** Set if its page is only a cover, and what it is about is attached to it. */
  cover: Cover | null;
  /** Files are attached to it, or to a page, that are still locked. No new file can have those. */
  hasLockedFiles: boolean;
  close: () => void;
}

/** Whatever it waits for is given up with the signal. */
export async function openPdf(file: File, typed = '', givenUp?: AbortSignal): Promise<OpenedPdf> {
  const { doc, bytes, password, lacksPages, close } = await openFile(file, typed, givenUp);
  try {
    const pages: Size[] = [];
    const refs: PageRef[] = [];
    for (let index = 0; index < doc.numPages; index++) {
      const page = await doc.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      pages.push({ width, height });
      refs.push(page.ref);
    }
    // Then nothing says whether the other reader means the same page, and the new file is not made on a guess.
    if (refs.includes(null)) throw new OpenError('invalid');
    const written = await checkSaving(bytes, password, refs, givenUp);
    const { isSigned } = await untilHere(() => import('@jackofsome/pdf/signatures'), givenUp);
    const { lockedFiles } = await untilHere(() => import('@jackofsome/pdf/attached'), givenUp);
    return {
      fileName: file.name, bytes, password, doc, pages, refs, lacksPages, close,
      digitallySigned: isSigned(written), cover: await coverOf(doc, () => written, givenUp), hasLockedFiles: lockedFiles(written).size > 0,
    };
  } catch (error) {
    close();
    throw new OpenError(whyNotOpened(orTooLarge(error, bytes.length)), { cause: error });
  }
}
