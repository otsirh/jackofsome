import { inShorter, withRoom } from '@jackofsome/kit';
import { checkSaving, coverOf, openDocument, openFile, orTooLarge, refIn, type Cover, type OpenDocument } from '@jackofsome/pdf';

/** A file that is known to be a PDF this tool can work on. */
export interface Opened {
  /** What to start from for every limit: a copy, as the file was when it was opened, or the file itself. */
  file: File;
  /** How many bytes the file has that the person gave. In Chrome it may say 0 once it is gone, and a copy that was mended has another size. */
  size: number;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  pages: number;
  /** Not all of its pages could be found by way of its list, so whoever reads it again has to list them anew. */
  isRelisted: boolean;
  /** Some of them are missing. */
  lacksPages: boolean;
  /** The pages that are there, for `confirmPages`, without those that nobody can read. */
  shown: Page[];
  /** Set if its page is only a cover, and what it is about is attached to it. */
  cover: Cover | null;
}

/** What tells a page from the others in its file. */
interface Page {
  /** Which object of the file it is. Null: it is not an object of its own. */
  ref: { num: number; gen: number } | null;
  /** Its edges, its rotation and its scale. */
  frame: number[];
}

/**
 * Finds out whether the file is a PDF that this password opens, and keeps a copy of it, unless told not to. Every new limit
 * starts from the file as it came, and by then it may have been moved, or the smaller one may have been saved in its place.
 * A file that cannot be worked on fails with an OpenError that says why. Whatever this waits for is given up with the signal.
 */
export async function check(file: File, typed: string, { keep = true, givenUp }: { keep?: boolean; givenUp?: AbortSignal } = {}): Promise<Opened> {
  const { doc, bytes, password, isRelisted, lacksPages, close } = await openFile(file, typed, givenUp);
  try {
    const { name, type, lastModified } = file;
    const copy = () => new File(inShorter([bytes as Uint8Array<ArrayBuffer>]), name, { type, lastModified });
    // Without room for a copy the file itself has to do, as it does in a list.
    const kept = (keep && (await withRoom(copy))) || file;
    // A file that pdf-lib cannot read is spoken of when it is worked on, and not here.
    const cover = await coverOf(doc, () => checkSaving(bytes, password, undefined, givenUp).catch(() => null), givenUp);
    return { file: kept, size: file.size || bytes.length, password, pages: doc.numPages, isRelisted, lacksPages, shown: await shownIn(doc), cover };
  } catch (error) {
    throw orTooLarge(error, bytes.length);
  } finally {
    close();
  }
}

/**
 * Fails if the new file does not have the pages of the original, in their order. pdf.js showed those, and pdf-lib
 * wrote these, and the two may understand a damaged file in different ways. This tool never shows a page, so a wrong
 * one would come out only where the file is sent.
 */
export async function confirmPages(bytes: Uint8Array, { shown }: Opened, givenUp?: AbortSignal): Promise<void> {
  const { doc, isRelisted, close } = await openDocument(bytes, '', givenUp);
  try {
    const now = await shownIn(doc);
    const isSame = ({ ref, frame }: Page, index: number) => {
      const made = now[index]!;
      const kept = ref && refIn(bytes, ref);
      // A page that was no object of its own has become one. Of a number with many digits pdf-lib writes only as many as
      // count, and pdf.js then reads one that is not quite the same.
      return (!kept || (kept.num === made.ref?.num && kept.gen === made.ref.gen)) && frame.every((value, at) => Math.abs(value - made.frame[at]!) < 0.01);
    };
    // It is handed over as it is, and not as it was mended here.
    if (isRelisted || now.length !== shown.length || !shown.every(isSame)) throw new Error('The new file has other pages');
  } finally {
    close();
  }
}

async function shownIn(doc: OpenDocument['doc']): Promise<Page[]> {
  const pages: Page[] = [];
  // One after another: asked for all of them at once, pdf.js does not find a page that is listed twice.
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number).catch(() => null);
    if (page) pages.push({ ref: page.ref, frame: [...page.view, page.rotate, page.userUnit] });
  }
  return pages;
}
