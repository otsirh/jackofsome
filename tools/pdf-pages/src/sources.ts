import { aboutDrawing, drawScaled, encode, fitWithin, imageFailure, openImage, ReadBackError, type ImageFailure, type Lacks } from '@jackofsome/image';
import { FileError, freeCanvas, isMistake, isWordType, readBytes, realType, untilHere, type FileFailure } from '@jackofsome/kit';
import { checkSaving, coverOf, openDocument, whyNotOpened, type Cover, type PageRef } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { SourceData } from './engine/assemble.ts';

interface Common {
  id: string;
  name: string;
  pageCount: number;
  data: SourceData;
  close: () => void;
}

export type Source = Common & (
  | {
    kind: 'pdf'; doc: PDFDocumentProxy; digitallySigned: boolean;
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

/** Null when the user cancelled the password. A file may have to wait for a part of the site, until it is given up. */
export async function readSource(file: File, askPassword: AskPassword, givenUp: AbortSignal): Promise<Source | null> {
  const type = await realType(file);
  if (isWordType(type)) throw new AddError('word');
  if (type.startsWith('image/')) return readImage(file, givenUp);

  let original: Uint8Array | undefined;
  let typed = '';
  while (true) {
    try {
      original ??= await readBytes(file);
      const { doc, bytes, password, lacksPages, close } = await openDocument(original, typed, givenUp);
      try {
        // If one of them cannot be shown, the others can be taken from the file all the same.
        const pages = await refsOf(doc).catch(() => undefined);
        const checked = checkSaving(bytes, password, pages, givenUp);
        const read = await (pages ? checked : checked.catch(() => null));
        const { attachedTo, lockedFiles } = await untilHere(() => import('@jackofsome/pdf/attached'), givenUp);
        const { isSigned } = await untilHere(() => import('@jackofsome/pdf/signatures'), givenUp);
        return {
          id: crypto.randomUUID(), kind: 'pdf', name: file.name, pageCount: doc.numPages, doc, close, lacksPages,
          digitallySigned: read !== null && isSigned(read), cover: await coverOf(doc, () => read, givenUp),
          attached: read ? attachedTo(read).map(({ name }) => name) : [], hasLockedFiles: read !== null && lockedFiles(read).size > 0,
          data: { kind: 'pdf', bytes, password, pages },
        };
      } catch (error) {
        close();
        throw error;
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

/** About 190 dots per inch on A4: small print stays readable and ten photos still fit in an email. */
const LONGEST_SIDE = 2200;

/** Redrawing turns the photo the right way up, makes it smaller and drops the camera's data, such as location. */
async function readImage(file: File, givenUp: AbortSignal): Promise<Source> {
  try {
    const bitmap = await openImage(file, givenUp);
    const lacks = aboutDrawing(bitmap)?.lacks;
    const { width, height } = fitWithin(bitmap, LONGEST_SIDE);
    const canvas = drawScaled(bitmap, { width, height }, '#fff'); // JPEG has no transparency.
    bitmap.close();
    // Photos come many at a time, and each would hold its canvas until the browser got round to it.
    const blob = await encode(canvas, 'image/jpeg', 0.88).finally(() => freeCanvas(canvas));
    if (!blob) throw new Error('The browser could not encode the image');
    const url = URL.createObjectURL(blob);
    return {
      id: crypto.randomUUID(), kind: 'image', name: file.name, pageCount: 1, url, lacks, close: () => URL.revokeObjectURL(url),
      data: { kind: 'image', bytes: new Uint8Array(await blob.arrayBuffer()), width, height },
    };
  } catch (error) {
    if (error instanceof ReadBackError || error instanceof FileError) throw error;
    throw new AddError(imageFailure(error) ?? (isMistake(error) ? 'browser' : 'image'), { cause: error });
  }
}
