import { LoadError, readBytes } from '@jackofsome/kit';
import { decodeHeic } from './heic.ts';
import { isHeic } from './sniff.ts';
import { inspect } from './whole.ts';

/** The file ends before its picture does. What a browser would make of it is no result: half a picture, or a black one. */
export class CutOffError extends Error {}

/**
 * Opens an image the right way up, in any format the browser shows. HEIC, which only Safari
 * shows, is decoded here instead; that decoder is fetched when the first such file arrives.
 * Rejects when the file is not an image that can be opened, with a `CutOffError` when it is one but not all of it, and with
 * a `FileError` when it cannot be read.
 *
 * A decoder that does not arrive says nothing about the file. With a signal for when the image is given up, this waits
 * for it, as `untilHere` does for any file of the site. Without one it rejects with a `LoadError`, for whoever has other
 * images to go on with.
 */
export async function openImage(file: Blob, givenUp?: AbortSignal): Promise<ImageBitmap> {
  const { file: whole, lacks } = await inspect(file);
  if (lacks === 'picture') throw new CutOffError();
  try {
    return await decode(whole, givenUp);
  } catch (error) {
    throw lacks && !(error instanceof LoadError) ? new CutOffError('', { cause: error }) : error;
  }
}

async function decode(file: Blob, givenUp?: AbortSignal): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    // This also finds out if the file has gone away by now. The browser's error is the same as for one that is damaged.
    if (!isHeic(await readBytes(file, 64))) throw error;
    return decodeHeic(file, givenUp);
  }
}
