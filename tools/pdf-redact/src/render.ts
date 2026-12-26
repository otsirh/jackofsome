import { assertReadsBack, CanvasLimitError, encode, readPixels } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Beyond, Rect } from './boxes.ts';
import { drawPart, TooLargeError, UndrawnError } from './drawing.ts';
import { blacken, common, isEmpty, mend, packed, within, type Area } from './engine/pixels.ts';
import { partsOf, pixelsOf, pixelsWith, rastersOf, type Raster } from './engine/raster.ts';
import type { Part, Picture } from './engine/redact.ts';

/** Of the JPEG. Lower, and the edges of small letters start to smear; higher, and the file grows for nothing the eye can see. */
const QUALITY = 0.85;

/**
 * The page as a picture, with the boxes on it. Under a box the picture is one flat colour and
 * nothing else, so there is nothing to bring back: a blur or a mosaic can sometimes be undone.
 * Nor do the pixels beside it say anything: two pages that differ only under the boxes come out the same.
 * And if what is under a box, here or on another page, goes on right `beyond` an edge of what this one shows, the pixels
 * there get the colour of the ones next to them. Black would be a line that nobody has drawn.
 *
 * A very large page becomes several pictures, drawn and written one after another: all of its
 * pixels at once are more than a phone has room for.
 */
export async function pictureOf(page: PDFPageProxy, boxes: Rect[], beyond: Beyond[]): Promise<Picture> {
  const { width, height } = page.getViewport({ scale: 1 });
  const under = boxes.map((hidden): Beyond => ({ hidden, seen: { x: 0, y: 0, width, height } }));
  for (const raster of rastersOf({ width, height })) {
    try {
      const parts: Part[] = [];
      for (const part of partsOf(raster)) parts.push(await pictureOfPart(page, raster, part, under, beyond));
      return { width, height, parts };
    } catch (error) {
      // Sooner fewer pixels than a page from which something is missing.
      if (!(error instanceof TooLargeError)) throw error;
    }
  }
  throw new UndrawnError(page.pageNumber);
}

/**
 * Saved as its pixels without loss or as a JPEG, whichever is lighter. Sharp-edged text is the
 * first, at about a third of the weight, and a photo or a scan is the second.
 */
async function pictureOfPart(page: PDFPageProxy, raster: Raster, part: Area, under: Beyond[], beyond: Beyond[]): Promise<Part> {
  const [width, height] = [part.right - part.left, part.bottom - part.top];
  const place = { x: part.left / raster.across, y: part.top / raster.down, width: width / raster.across, height: height / raster.down };
  const drawn = document.createElement('canvas');
  const flat = document.createElement('canvas');
  try {
    flat.width = width;
    flat.height = height;
    // In memory and not on the graphics card, as pdf.js keeps its own: the picture is read back below.
    const context = flat.getContext('2d', { willReadFrequently: true });
    if (!context) throw new CanvasLimitError('No room for another canvas');
    // On some pages pdf.js reads back what it has drawn so far and draws with that.
    assertReadsBack();
    const spares = await drawPart(page, drawn, raster, part, [...under, ...beyond]);
    const onPart = (area: Area) => within(common(area, part), part);
    const covered = under.map((box, index) => onPart(pixelsWith(box, raster, spares[index]!))).filter((area) => !isEmpty(area));
    const lost = beyond.map((edge, index) => ({ area: onPart(pixelsWith(edge, raster, spares[under.length + index]!)), seen: onPart(pixelsOf(edge.seen, raster)) }))
      .filter(({ area }) => !isEmpty(area));

    // pdf.js leaves its canvas the way the page left it: clipped, turned or see-through, for all
    // this code can tell. The boxes go on a canvas of their own, where a fill is sure to be a fill.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(drawn, 0, 0);
    context.fillStyle = '#000';
    for (const { left, top, right, bottom } of covered) context.fillRect(left, top, right - left, bottom - top);

    const pixels = readPixels(context);
    const { data } = pixels;
    blacken(data, width, covered);
    if (lost.length > 0) mend(data, width, lost, covered);
    for (const { area: { left, top, right, bottom } } of lost) context.putImageData(pixels, 0, 0, left, top, right - left, bottom - top);
    const jpeg = await encode(flat, 'image/jpeg', QUALITY);
    if (!jpeg) throw new CanvasLimitError('The browser could not write the picture');
    // Without the room to pack the pixels, the JPEG is still the whole picture.
    const exact = await packed(data, jpeg.size).catch(() => null);
    if (exact) return { ...place, bytes: exact.bytes, pixels: { width, height, gray: exact.gray } };
    return { ...place, bytes: new Uint8Array(await jpeg.arrayBuffer()) };
  } finally {
    freeCanvas(drawn);
    freeCanvas(flat);
  }
}
