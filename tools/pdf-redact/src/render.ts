import { CanvasLimitError, encode, safeSize } from '@handy/image';
import { freeCanvas } from '@handy/kit';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Rect } from './boxes.ts';
import { blacken, packed } from './engine/pixels.ts';
import type { Picture } from './engine/redact.ts';

/** Pixels for an inch of the page, as an office scanner makes them: small print stays readable, on paper too. */
const DPI = 200;
/** Of the JPEG. Lower, and the edges of small letters start to smear; higher, and the file grows for nothing the eye can see. */
const QUALITY = 0.85;

/**
 * The page as a picture, with the boxes on it. Under a box the picture is one flat colour and
 * nothing else, so there is nothing to bring back: a blur or a mosaic can sometimes be undone.
 *
 * Saved as its pixels without loss or as a JPEG, whichever is lighter. Sharp-edged text is the
 * first, at about a third of the weight, and a photo or a scan is the second.
 */
export async function pictureOf(page: PDFPageProxy, boxes: Rect[]): Promise<Picture> {
  const { width, height } = page.getViewport({ scale: 1 });
  // A very large page gets fewer pixels for an inch: more than this, some browsers cannot draw.
  const size = safeSize({ width: Math.round((width * DPI) / 72), height: Math.round((height * DPI) / 72) });
  const drawn = document.createElement('canvas');
  const flat = document.createElement('canvas');
  try {
    drawn.width = flat.width = size.width;
    drawn.height = flat.height = size.height;
    // In memory and not on the graphics card, as pdf.js keeps its own: the picture is read back below.
    const context = flat.getContext('2d', { willReadFrequently: true });
    if (!context) throw new CanvasLimitError('No room for another canvas');
    await page.render({ canvas: drawn, viewport: page.getViewport({ scale: size.width / width }) }).promise;

    // pdf.js leaves its canvas the way the page left it: clipped, turned or see-through, for all
    // this code can tell. The boxes go on a canvas of their own, where a fill is sure to be a fill.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(drawn, 0, 0);
    context.fillStyle = '#000';
    // Out to whole pixels, so that nothing shows through at the edge of a box.
    const covered = boxes.map((box) => ({
      left: Math.max(0, Math.floor((box.x * size.width) / width)),
      top: Math.max(0, Math.floor((box.y * size.height) / height)),
      right: Math.min(size.width, Math.ceil(((box.x + box.width) * size.width) / width)),
      bottom: Math.min(size.height, Math.ceil(((box.y + box.height) * size.height) / height)),
    }));
    for (const { left, top, right, bottom } of covered) context.fillRect(left, top, right - left, bottom - top);

    const data = read(context, size);
    blacken(data, size.width, covered);
    const jpeg = await encode(flat, 'image/jpeg', QUALITY);
    if (!jpeg) throw new CanvasLimitError('The browser could not write the picture');
    // Without the room to pack the pixels, the JPEG is still the whole picture.
    const exact = await packed(data, jpeg.size).catch(() => null);
    if (exact) return { bytes: exact.bytes, pixels: { ...size, gray: exact.gray }, width, height };
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width, height };
  } finally {
    freeCanvas(drawn);
    freeCanvas(flat);
  }
}

/** Every pixel of the canvas: red, green, blue and how solid it is. */
function read(context: CanvasRenderingContext2D, { width, height }: { width: number; height: number }): Uint8ClampedArray {
  try {
    return context.getImageData(0, 0, width, height).data;
  } catch (error) {
    throw new CanvasLimitError('No room to read the picture back', { cause: error });
  }
}
