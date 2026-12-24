import { concatTransformationMatrix, drawObject, PDFDocument, PDFPage, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import { PageCopier } from '@handy/pdf/copy';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** A page as it looks with its boxes on, and the size of the page in points. */
export interface Picture {
  /** A JPEG. With `pixels`, the pixels themselves instead, a row after another and deflated. */
  bytes: Uint8Array;
  /** How many of them there are, and whether each is one byte of gray or three of colour. */
  pixels?: { width: number; height: number; gray: boolean };
  width: number;
  height: number;
}

/** Which object of the file a page is, as pdf.js says it. None: the page is not an object of its own. */
export type PageRef = { num: number; gen: number } | null;

export interface Original {
  bytes: Uint8Array;
  /** As the reader that showed it found: see `isLocked`. */
  locked: boolean;
  password: string;
  /** The pages that were shown, in their order. The pictures are told apart by their place among them. */
  pages: PageRef[];
}

/**
 * Whether the file is locked. The reader that shows it is the one to ask: pdf-lib takes for locked
 * any file in which a list of objects says so, also a list that a later save left behind. A file
 * that pdf-lib itself unlocked once is like that, and it then asks for a password that no one has.
 */
export async function isLocked(doc: PDFDocumentProxy): Promise<boolean> {
  const { info } = await doc.getMetadata();
  return Boolean((info as { EncryptFilterName?: unknown }).EncryptFilterName);
}

/**
 * Some of the pages that were to stay as they are (zero-based) cannot be read. What such a page
 * draws is then unknown, and a page of this kind is kept with everything it could draw, which in
 * many files is every picture of every page. As a picture itself, it carries nothing.
 */
export class UnreadablePagesError extends Error {
  constructor(readonly pages: number[]) {
    super(`Cannot read page ${pages.map((page) => page + 1).join(', ')}`);
  }
}

/**
 * A new file in which each page that has a picture is that picture and nothing more. The other
 * pages are copied as they are, with only what they show.
 *
 * Nothing else is taken from the original: not its bookmarks, attached files, title or author, and
 * not the earlier versions of itself that a file may still hold. The original is read, never
 * changed and saved again, because then all of that would stay.
 */
export async function redact(original: Original, pictures: ReadonlyMap<number, Picture>): Promise<Uint8Array> {
  const lock = original.locked ? { password: original.password } : { ignoreEncryption: true };
  const doc = await PDFDocument.load(original.bytes, { ...lock, updateMetadata: false });
  // Two readers may not find the same pages in a damaged file. If this one saw others, or in another
  // order, a picture would take the place of the wrong page, and the right one would stay as it is.
  const count = doc.getPageCount();
  const same = count === original.pages.length && doc.getPages().every(({ ref }, index) => {
    const shown = original.pages[index];
    return ref.objectNumber === shown?.num && ref.generationNumber === shown.gen;
  });
  if (!same) throw new Error('The pages are not the ones that were shown');
  const result = await PDFDocument.create();

  const redacted = new Map<number, PDFPage>();
  for (const [index, { bytes, pixels, width, height }] of pictures) {
    const page = PDFPage.create(result);
    page.setSize(width, height);
    if (pixels) {
      // pdf-lib embeds pictures only from JPEG and PNG files. Pixels go in as the image they already are.
      const image = result.context.register(result.context.stream(bytes, {
        Type: 'XObject', Subtype: 'Image', Width: pixels.width, Height: pixels.height,
        ColorSpace: pixels.gray ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode',
      }));
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, 0, 0), drawObject(page.node.newXObject('Image', image)), popGraphicsState());
    } else {
      page.drawImage(await result.embedJpg(bytes), { x: 0, y: 0, width, height });
    }
    redacted.set(index, page);
  }

  const kept = Array.from({ length: count }, (_, index) => index).filter((index) => !redacted.has(index));
  const copier = new PageCopier(result);
  const copies = copier.copy(doc, kept, redacted);
  const unread = kept.filter((_, position) => copier.unread.includes(copies[position]!));
  if (unread.length > 0) throw new UnreadablePagesError(unread);

  for (let index = 0; index < count; index++) result.addPage(redacted.get(index) ?? copies[kept.indexOf(index)]!);
  copier.finish();
  return result.save({ updateFieldAppearances: false });
}
