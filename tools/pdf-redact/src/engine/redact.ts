import { concatTransformationMatrix, drawObject, PDFDocument, popGraphicsState, pushGraphicsState, type PDFPage } from '@cantoo/pdf-lib';
import { bareJpeg } from '@jackofsome/image/jpeg';
import type { PageRef } from '@jackofsome/pdf';
import { beyondOf, carriersOf, type Box } from '@jackofsome/pdf/carriers';
import { PageCopier } from '@jackofsome/pdf/copy';
import { cutFonts, renameAll } from '@jackofsome/pdf/fonts';
import { partedScans, rewriteScans, scansIn } from '@jackofsome/pdf/scans';
import { load, pageFor } from '@jackofsome/pdf/write';
import { Util, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { rectFrom, type Beyond, type Rect, type Size } from '../boxes.ts';

/** A page as it looks with its boxes on: its size in points, and the parts it is made of, each drawn over the ones before it. */
export interface Picture extends Size {
  parts: Part[];
}

/** A picture and its place on the page, in points from the top left corner. */
export interface Part extends Rect {
  /** A JPEG. With `pixels`, the pixels themselves instead, a row after another and deflated. */
  bytes: Uint8Array;
  /** How many of them there are, and whether each is one byte of gray or three of colour. */
  pixels?: { width: number; height: number; gray: boolean };
}

export interface Original {
  bytes: Uint8Array;
  /** As `openDocument` gives it back. */
  password: string | null;
  /** The pages that were shown, in their order. The pictures are told apart by their place among them. */
  pages: PageRef[];
}

/** What there is to be known about the new file: pages (zero-based) that stay as they are, and still are not as they were. */
export interface Told {
  /** They are in a font that stays whole, and it may tell which letters were on the ones that became pictures. */
  fontTellsOn: number[];
  /** A form on them does not do by itself any more all that it did, such as adding up a total of which a part is on a page that became a picture. */
  stoppedOn: number[];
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

/** Reads the original, for `alsoPictures` and then for `redact`. */
export async function loadOriginal({ bytes, password, pages }: Original, givenUp?: AbortSignal): Promise<PDFDocument> {
  const doc = await load(bytes, password, { pages, givenUp });
  // Two readers may not find the same pages in a damaged file. If this one saw others, or in another
  // order, a picture would take the place of the wrong page, and the right one would stay as it is.
  const same = doc.getPageCount() === pages.length && doc.getPages().every(({ ref }, index) => {
    const shown = pages[index];
    return ref.objectNumber === shown?.num && ref.generationNumber === shown.gen;
  });
  if (!same) throw new Error('The pages are not the ones that were shown');
  return doc;
}

/**
 * The pages that have no box and must be pictures all the same (zero-based): what is under the boxes is in them too, but not
 * to be seen. Of one tall picture on several pages, each shows its own part and brings along all of it. `shown` is the
 * same file as the person saw it, for that is how the places of the boxes are measured.
 */
export async function alsoPictures(original: PDFDocument, shown: PDFDocumentProxy, boxes: ReadonlyMap<number, Rect[]>): Promise<number[]> {
  return carriersOf(original, await inFile(shown, boxes), original.getPageIndices().filter((index) => !boxes.has(index)));
}

/** What of all that is under the boxes lies beyond the edges of what these pages show, for each of them. */
export async function beyondEdges(original: PDFDocument, shown: PDFDocumentProxy, boxes: ReadonlyMap<number, Rect[]>, pages: number[]): Promise<Map<number, Beyond[]>> {
  const found = new Map<number, Beyond[]>();
  for (const [index, edges] of beyondOf(original, await inFile(shown, boxes), pages)) {
    const viewport = (await shown.getPage(index + 1)).getViewport({ scale: 1 });
    const corner = (atX: number, atY: number) => {
      const [x, y] = viewport.convertToViewportPoint(atX, atY) as [number, number];
      return { x, y };
    };
    const asSeen = ([left, bottom, right, top]: Box) => rectFrom(corner(left, bottom), corner(right, top));
    found.set(index, edges.map(({ hidden, seen, picture }) => ({ hidden: asSeen(hidden), seen: asSeen(seen), picture: picture && asSeen(picture) })));
  }
  return found;
}

/** The boxes of each page in the measures of the file. */
async function inFile(shown: PDFDocumentProxy, boxes: ReadonlyMap<number, Rect[]>): Promise<Map<number, Box[]>> {
  const found = new Map<number, Box[]>();
  for (const [index, own] of boxes) {
    const viewport = (await shown.getPage(index + 1)).getViewport({ scale: 1 });
    found.set(index, own.map(({ x, y, width, height }) =>
      Util.normalizeRect([...viewport.convertToPdfPoint(x, y), ...viewport.convertToPdfPoint(x + width, y + height)]) as Box));
  }
  return found;
}

/**
 * A new file in which each page that has a picture is that picture and nothing more. The other
 * pages are copied as they are, with only what they show.
 *
 * Nothing else is taken from the original but its language: not its bookmarks, attached files, title
 * or author, and not the earlier versions of itself that a file may still hold. The original is read,
 * never changed and saved again, because then all of that would stay. It is of no use afterwards.
 *
 * The fonts of the other pages have only the letters that these show. What these pages call their fonts, pictures and the
 * like is new, too. Scans that were made of the same shapes as some of those that stay behind get dots of their own.
 */
export async function redact(
  original: PDFDocument, pictures: ReadonlyMap<number, Picture>, tell: (told: Told) => void = () => {}, givenUp?: AbortSignal,
): Promise<Uint8Array> {
  const count = original.getPageCount();
  const result = await PDFDocument.create();

  const redacted = new Map<number, PDFPage>();
  for (const [index, { width, height, parts }] of pictures) {
    const page = pageFor(result, { width, height });
    for (const { bytes, pixels, ...part } of parts) {
      // A PDF counts from the foot of the page.
      const place = { x: part.x, y: height - part.y - part.height, width: part.width, height: part.height };
      if (pixels) {
        // pdf-lib embeds pictures only from JPEG and PNG files. Pixels go in as the image they already are.
        const image = result.context.register(result.context.stream(bytes, {
          Type: 'XObject', Subtype: 'Image', Width: pixels.width, Height: pixels.height,
          ColorSpace: pixels.gray ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode',
        }));
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(place.width, 0, 0, place.height, place.x, place.y), drawObject(page.node.newXObject('Image', image)), popGraphicsState());
      } else {
        // Safari puts notes of its own into every JPEG that it makes.
        page.drawImage(await result.embedJpg(bareJpeg(bytes, { profile: true }) ?? bytes), place);
      }
    }
    redacted.set(index, page);
  }

  const kept = Array.from({ length: count }, (_, index) => index).filter((index) => !redacted.has(index));
  const fontTellsOn = await cutFonts(original, kept);
  await renameAll(original, kept);
  const scans = scansIn(original);
  const copier = new PageCopier(result);
  const copies = copier.copy(original, kept, redacted);
  const unread = kept.filter((_, position) => copier.unread.includes(copies[position]!));
  if (unread.length > 0) throw new UnreadablePagesError(unread);

  for (let index = 0; index < count; index++) result.addPage(redacted.get(index) ?? copies[kept.indexOf(index)]!);
  copier.finish();
  tell({ fontTellsOn, stoppedOn: kept.filter((_, position) => copier.stopped.has(copies[position]!)) });
  await rewriteScans(result, partedScans(result, scans), givenUp);
  return result.save({ updateFieldAppearances: false });
}
