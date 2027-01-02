import {
  aboutDrawing, drawScaled, encode, fitWithin, imageFailure, openImage, partsOf, ReadBackError, type Area, type ImageFailure, type Lacks, type Size,
} from '@jackofsome/image';
import { addressOf, endAddress, FileError, freeCanvas, isMistake, isWordType, readBytes, realType, untilHere, type FileFailure } from '@jackofsome/kit';
import { checkSaving, coverOf, openDocument, orTooLarge, whyNotOpened, type Cover, type PageRef, type Reopened } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Part, SourceData } from './engine/assemble.ts';
import { LONGEST_SIDE, longestFor, pixelsFor } from './engine/photo.ts';
import type { FewOpen, Kept } from './fewOpen.ts';

interface Common {
  id: string;
  name: string;
  pageCount: number;
  data: SourceData;
  close: () => void;
}

export type Source = Common & (
  | {
    kind: 'pdf'; digitallySigned: boolean;
    /** Has something done with the document itself, which is not always open. */
    use: Kept<Reopened>['use'];
    /** Some of its pages are missing, and there are no tiles for them. */
    lacksPages: boolean;
    /** Set if its page is only a cover, and what it is about is attached to it. */
    cover: Cover | null;
    /** The names of the files that are attached to it as a whole. */
    attached: string[];
    /** Others are still locked, also some with a mark on a page. No new file can have those. */
    hasLockedFiles: boolean;
  }
  | { kind: 'image'; url: string; lacks?: Lacks }
);

export type AddFailure = 'word' | 'xfa' | 'no-pages' | 'other-lock' | 'invalid' | 'image' | 'missing' | 'browser' | ImageFailure | FileFailure;

export class AddError extends Error {
  constructor(readonly reason: AddFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

/** Asks the user for a file's password. Null when they give up on the file. */
export type AskPassword = (name: string, wrong: boolean) => Promise<string | null>;

/**
 * Null when the user cancelled the password. A PDF is one of `documents` from then on. A file may have to wait for a part of
 * the site, until it is given up.
 */
export async function readSource(
  file: File, askPassword: AskPassword, documents: FewOpen<Reopened>, givenUp: AbortSignal,
): Promise<Source | null> {
  const type = await realType(file);
  if (isWordType(type)) throw new AddError('word');
  if (type.startsWith('image/')) return readImage(file, givenUp);

  let original: Uint8Array | undefined;
  let typed = '';
  while (true) {
    try {
      original ??= await readBytes(file);
      const { doc, bytes, password, lacksPages, close, leave, again } = await openDocument(original, typed, givenUp);
      try {
        // If one of them cannot be shown, the others can be taken from the file all the same.
        const pages = await refsOf(doc).catch(() => undefined);
        const checked = checkSaving(bytes, password, pages, givenUp);
        const read = await (pages ? checked : checked.catch(() => null));
        const { attachedTo, lockedFiles } = await untilHere(() => import('@jackofsome/pdf/attached'), givenUp);
        const { isSigned } = await untilHere(() => import('@jackofsome/pdf/signatures'), givenUp);
        const cover = await coverOf(doc, () => read, givenUp);
        return {
          id: crypto.randomUUID(), kind: 'pdf', name: file.name, pageCount: doc.numPages, lacksPages, cover,
          digitallySigned: read !== null && isSigned(read),
          attached: read ? attachedTo(read).map(({ name }) => name) : [], hasLockedFiles: read !== null && lockedFiles(read).size > 0,
          data: { kind: 'pdf', bytes, password, pages },
          ...documents.add({ doc, close, leave }, again),
        };
      } catch (error) {
        close();
        throw orTooLarge(error, bytes.length);
      }
    } catch (error) {
      const reason = whyNotOpened(error);
      if (reason !== 'password' && reason !== 'wrong-password') throw new AddError(reason, { cause: error });
      const answer = await askPassword(file.name, reason === 'wrong-password');
      if (answer === null) return null;
      typed = answer;
    }
  }
}

/** Which object of the file each page is. */
async function refsOf(doc: PDFDocumentProxy): Promise<PageRef[]> {
  const refs: PageRef[] = [];
  // One after another: asked for all of them at once, pdf.js does not find a page that is listed twice.
  for (let number = 1; number <= doc.numPages; number++) refs.push((await doc.getPage(number)).ref);
  return refs;
}

/** Redrawing turns the photo the right way up, makes it smaller and drops the camera's data, such as location. */
async function readImage(file: File, givenUp: AbortSignal): Promise<Source> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await openImage(file, givenUp);
    const longest = longestFor(bitmap);
    // A drawing has as many pixels as it is asked for, and what shape it has is known only now.
    if (aboutDrawing(bitmap) && Math.max(bitmap.width, bitmap.height) < longest) {
      const sharper = await openImage(file, givenUp, longest).catch((error: unknown) => console.error(error));
      // Where there is no room for so many, it stays as it came.
      if (sharper) {
        bitmap.close();
        bitmap = sharper;
      }
    }
    const size = pixelsFor(bitmap);
    const parts: { jpeg: Blob; place: Omit<Part, 'bytes'> }[] = [];
    for (const area of partsOf(size)) parts.push(await draw(bitmap, size, area));
    // A long one is in several parts, or takes more memory than the small picture of a page is worth.
    const isLong = Math.max(size.width, size.height) > LONGEST_SIDE;
    const url = addressOf(isLong ? await jpegOf(drawScaled(bitmap, fitWithin(bitmap, LONGEST_SIDE), '#fff')) : parts[0]!.jpeg);
    return {
      id: crypto.randomUUID(), kind: 'image', name: file.name, pageCount: 1, url, lacks: aboutDrawing(bitmap)?.lacks, close: () => endAddress(url),
      data: { kind: 'image', ...size, parts: await Promise.all(parts.map(async ({ jpeg, place }) => ({ bytes: new Uint8Array(await jpeg.arrayBuffer()), ...place }))) },
    };
  } catch (error) {
    if (error instanceof ReadBackError || error instanceof FileError) throw error;
    throw new AddError(imageFailure(error) ?? (isMistake(error) ? 'browser' : 'image'), { cause: error });
  } finally {
    bitmap?.close();
  }
}

/** A part of a picture that is to have this size, or all of it. */
async function draw(bitmap: ImageBitmap, size: Size, { left, top, right, bottom }: Area): Promise<{ jpeg: Blob; place: Omit<Part, 'bytes'> }> {
  const [across, down] = [bitmap.width / size.width, bitmap.height / size.height];
  // It begins and ends between two pixels of the file, or a light line would run through where two parts meet.
  const [x, y] = [Math.floor(left * across), Math.floor(top * down)];
  const [width, height] = [Math.min(bitmap.width, Math.ceil(right * across)) - x, Math.min(bitmap.height, Math.ceil(bottom * down)) - y];
  const isAll = width === bitmap.width && height === bitmap.height;
  const piece = isAll ? bitmap : await createImageBitmap(bitmap, x, y, width, height);
  try {
    const place = { x: x / across, y: y / down, width: width / across, height: height / down };
    return { jpeg: await jpegOf(drawScaled(piece, { width: Math.round(place.width), height: Math.round(place.height) }, '#fff')), place };
  } finally {
    if (!isAll) piece.close();
  }
}

/** What is on a canvas, as a file. JPEG has no transparency, so the canvas has none either. */
async function jpegOf(canvas: HTMLCanvasElement): Promise<Blob> {
  // Photos come many at a time, and each would hold its canvas until the browser got round to it.
  const blob = await encode(canvas, 'image/jpeg', 0.88).finally(() => freeCanvas(canvas));
  if (!blob) throw new Error('The browser could not encode the image');
  return blob;
}
