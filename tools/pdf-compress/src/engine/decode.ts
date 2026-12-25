// @ts-expect-error It comes without types.
import { JpegImage } from 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.min.mjs';
import { readJpeg } from './jpeg.ts';

/**
 * The bare samples of a JPEG, as they are meant in a PDF. The reader is the one in pdf.js: a browser would make red, green and blue of the
 * inks of a press, by its own idea of them. Null if the JPEG is damaged, or not the picture it should be. Throws when there is no room for them.
 */
export function samplesIn(jpeg: Uint8Array, width: number, height: number, components: number): Uint8Array | null {
  const info = readJpeg(jpeg);
  if (info?.width !== width || info.height !== height || info.components !== components) return null;
  try {
    const image = new JpegImage();
    image.parse(jpeg);
    return new Uint8Array(image.getData({ width, height, isSourcePDF: true }).buffer);
  } catch (error) {
    if (error instanceof RangeError || !(error instanceof Error)) throw error;
    return null;
  }
}
