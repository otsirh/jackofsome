import { decodeHeic } from './heic.ts';
import { isHeic } from './sniff.ts';

/**
 * Opens an image the right way up, in any format the browser shows. HEIC, which only Safari
 * shows, is decoded here instead; that decoder is fetched when the first such file arrives.
 * Rejects when the file is not an image that can be opened.
 */
export async function openImage(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    if (!isHeic(new Uint8Array(await file.slice(0, 64).arrayBuffer()))) throw error;
    return decodeHeic(file);
  }
}
