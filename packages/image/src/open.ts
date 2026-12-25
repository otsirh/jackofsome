import { decodeHeic } from './heic.ts';
import { isHeic } from './sniff.ts';
import { inspect } from './whole.ts';

/** The file ends before its picture does. What a browser would make of it is no result: half a picture, or a black one. */
export class CutOffError extends Error {}

/**
 * Opens an image the right way up, in any format the browser shows. HEIC, which only Safari
 * shows, is decoded here instead; that decoder is fetched when the first such file arrives.
 * Rejects when the file is not an image that can be opened, and with a `CutOffError` when it is one but not all of it.
 */
export async function openImage(file: Blob): Promise<ImageBitmap> {
  const { file: whole, lacks } = await inspect(file);
  if (lacks === 'picture') throw new CutOffError();
  try {
    return await decode(whole);
  } catch (error) {
    throw lacks ? new CutOffError('', { cause: error }) : error;
  }
}

async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    if (!isHeic(new Uint8Array(await file.slice(0, 64).arrayBuffer()))) throw error;
    return decodeHeic(file);
  }
}
