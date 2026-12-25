import { openDocument, openFile, type OpenDocument } from '@jackofsome/pdf';

/** A file that is known to be a PDF this tool can work on. */
export interface Opened {
  file: File;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  pages: number;
  /** The same pages, for `confirmPages`, without those that are missing in a damaged file. */
  shown: Page[];
  digitallySigned: boolean;
}

/** What tells a page from the others in its file. */
interface Page {
  /** Which object of the file it is. Null: it is not an object of its own. */
  ref: string | null;
  /** Its edges, its rotation and its scale. */
  frame: number[];
}

/**
 * Finds out whether the file is a PDF that this password opens. Nothing of the file is kept:
 * it is read again for each new limit, so that it does not take memory twice in between.
 * A file that cannot be worked on fails with an OpenError that says why.
 */
export async function check(file: File, typed: string): Promise<Opened> {
  const { doc, password, close } = await openFile(file, typed);
  try {
    const signatures = await doc.getSignatures();
    return { file, password, pages: doc.numPages, shown: await shownIn(doc), digitallySigned: Boolean(signatures?.length) };
  } finally {
    close();
  }
}

/**
 * Fails if the new file does not have the pages of the original, in their order. pdf.js showed those, and pdf-lib
 * wrote these, and the two may understand a damaged file in different ways. This tool never shows a page, so a wrong
 * one would come out only where the file is sent.
 */
export async function confirmPages(bytes: Uint8Array, { shown }: Opened): Promise<void> {
  const { doc, close } = await openDocument(bytes);
  try {
    const now = await shownIn(doc);
    const isSame = ({ ref, frame }: Page, index: number) => {
      const made = now[index]!;
      // pdf-lib leaves every object its number, and a page that had none has got one. Of a number with many digits it
      // writes only as many as count, and pdf.js then reads one that is not quite the same.
      return (ref === null || ref === made.ref) && frame.every((value, at) => Math.abs(value - made.frame[at]!) < 0.01);
    };
    if (now.length !== shown.length || !shown.every(isSame)) throw new Error('The new file has other pages');
  } finally {
    close();
  }
}

async function shownIn(doc: OpenDocument['doc']): Promise<Page[]> {
  const pages: Page[] = [];
  // One after another: asked for all of them at once, pdf.js does not find a page that is listed twice.
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number).catch(() => null);
    if (page) pages.push({ ref: page.ref && `${page.ref.num} ${page.ref.gen}`, frame: [...page.view, page.rotate, page.userUnit] });
  }
  return pages;
}
