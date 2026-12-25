import { assertReadsBack, CanvasLimitError, encode, readPixels } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import { draw } from '@jackofsome/pdf';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Rect } from './boxes.ts';
import { blacken, packed } from './engine/pixels.ts';
import { pixelsUnder, rasterOf } from './engine/raster.ts';
import type { Picture } from './engine/redact.ts';

/** Of the JPEG. Lower, and the edges of small letters start to smear; higher, and the file grows for nothing the eye can see. */
const QUALITY = 0.85;

/** The page cannot be drawn, or not all of it: a picture on it cannot be read. It would be lost, and nobody would notice. */
export class UndrawnError extends Error {
  /** As people count them. */
  constructor(readonly page: number) {
    super(`Page ${page} cannot be drawn whole`);
  }
}

/**
 * The page as a picture, with the boxes on it. Under a box the picture is one flat colour and
 * nothing else, so there is nothing to bring back: a blur or a mosaic can sometimes be undone.
 *
 * Saved as its pixels without loss or as a JPEG, whichever is lighter. Sharp-edged text is the
 * first, at about a third of the weight, and a photo or a scan is the second.
 */
export async function pictureOf(page: PDFPageProxy, boxes: Rect[]): Promise<Picture> {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const raster = rasterOf(viewport);
  const drawn = document.createElement('canvas');
  const flat = document.createElement('canvas');
  try {
    drawn.width = flat.width = raster.width;
    drawn.height = flat.height = raster.height;
    // In memory and not on the graphics card, as pdf.js keeps its own: the picture is read back below.
    const context = flat.getContext('2d', { willReadFrequently: true });
    if (!context) throw new CanvasLimitError('No room for another canvas');
    // On some pages pdf.js reads back what it has drawn so far and draws with that.
    assertReadsBack();
    const whole = await draw(page, { canvas: drawn, viewport, transform: [raster.across, 0, 0, raster.down, 0, 0] }).whole.catch((error: unknown) => {
      console.error(error);
      return false;
    });
    if (!whole) throw new UndrawnError(page.pageNumber);

    // pdf.js leaves its canvas the way the page left it: clipped, turned or see-through, for all
    // this code can tell. The boxes go on a canvas of their own, where a fill is sure to be a fill.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, raster.width, raster.height);
    context.drawImage(drawn, 0, 0);
    context.fillStyle = '#000';
    const covered = boxes.map((box) => pixelsUnder(box, raster));
    for (const { left, top, right, bottom } of covered) context.fillRect(left, top, right - left, bottom - top);

    const { data } = readPixels(context);
    blacken(data, raster.width, covered);
    const jpeg = await encode(flat, 'image/jpeg', QUALITY);
    if (!jpeg) throw new CanvasLimitError('The browser could not write the picture');
    // Without the room to pack the pixels, the JPEG is still the whole picture.
    const exact = await packed(data, jpeg.size).catch(() => null);
    if (exact) return { bytes: exact.bytes, pixels: { width: raster.width, height: raster.height, gray: exact.gray }, width, height };
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width, height };
  } finally {
    freeCanvas(drawn);
    freeCanvas(flat);
  }
}
