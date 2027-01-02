import { LoadError, readBytes } from '@jackofsome/kit';
import { decodeHeic } from './heic.ts';
import { isAvif, isHeic } from './sniff.ts';
import { DrawingError, openSvg } from './svg.ts';
import { inspect } from './whole.ts';

/** The file ends before its picture does. What a browser would make of it is no result: half a picture, or a black one. */
export class CutOffError extends Error {}

/** Why an image is not opened, where its file is the reason. `imageMessages` has a sentence for each. */
export type ImageFailure = DrawingError['reason'];

export function imageFailure(error: unknown): ImageFailure | null {
  if (error instanceof CutOffError) return 'cutOff';
  return error instanceof DrawingError ? error.reason : null;
}

/**
 * Opens an image the right way up, in any format the browser shows. HEIC, which only Safari
 * shows, is decoded here instead; that decoder is fetched when the first such file arrives.
 * A drawing (SVG) has no pixels of its own. It gets as many as make it sharp, and a longer side of at least `longest`.
 * Rejects when the file is not an image that can be opened, with an error that `imageFailure` knows when it is one, and with
 * a `FileError` when it cannot be read.
 *
 * A decoder that does not arrive says nothing about the file. With a signal for when the image is given up, this waits
 * for it, as `untilHere` does for any file of the site. Without one it rejects with a `LoadError`, also when the decoder is
 * only long in coming, for whoever has other images to go on with.
 */
export async function openImage(file: Blob, givenUp?: AbortSignal, longest?: number): Promise<ImageBitmap> {
  const drawing = await openSvg(file, longest);
  if (drawing) return drawing;
  const { file: whole, lacks, isHdr = false } = await inspect(file);
  if (lacks === 'picture') throw new CutOffError();
  try {
    return await decode(whole, isHdr, givenUp);
  } catch (error) {
    throw lacks && !(error instanceof LoadError) ? new CutOffError('', { cause: error }) : error;
  }
}

async function decode(file: Blob, isHdr: boolean, givenUp?: AbortSignal): Promise<ImageBitmap> {
  try {
    return await (isHdr ? openShown(file) : createImageBitmap(file));
  } catch (error) {
    // This also finds out if the file has gone away by now. The browser's error is the same as for one that is damaged.
    const start = await readBytes(file, 64);
    if (isHeic(start)) return decodeHeic(file, givenUp);
    if (isAvif(start)) return openShown(file);
    throw error;
  }
}

/**
 * Opens what the browser shows in a page. Firefox shows a film in AVIF that does not list `avif` among the kinds of file that
 * it is, and refuses to open it: many a film lists only `avis`. With damaged files it is as strict here as there.
 * Safari 18 shows a photo for HDR as it should be, and opens it much too dark (measured on iPhones with 18.5 and 18.6).
 */
async function openShown(file: Blob): Promise<ImageBitmap> {
  const image = new Image();
  const address = URL.createObjectURL(file);
  try {
    image.src = address;
    await image.decode();
    return await createImageBitmap(image);
  } finally {
    URL.revokeObjectURL(address);
  }
}
