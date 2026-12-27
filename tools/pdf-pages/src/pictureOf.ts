import { assertReadsBack, encode, safeSize } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import { draw, seeThrough } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Picture } from './engine/assemble.ts';

/** Pixels for an inch of the page, as an office scanner makes them: small print stays readable, on paper too. */
const DPI = 200;
/** Of the JPEG. Below this, small letters get a shadow around them. */
const QUALITY = 0.9;

/** Draws a page (zero-based) the way it is shown on the screen, with its notes and fields. */
export async function pictureOf(doc: PDFDocumentProxy, index: number): Promise<Picture> {
  const page = await doc.getPage(index + 1);
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  // A very large page gets fewer pixels for an inch: more than this, some browsers cannot draw.
  const size = safeSize({ width: Math.round((width * DPI) / 72), height: Math.round((height * DPI) / 72) });
  const canvas = document.createElement('canvas');
  try {
    canvas.width = size.width;
    canvas.height = size.height;
    seeThrough(canvas);
    // On some pages pdf.js reads back what it has drawn so far and draws with that.
    assertReadsBack();
    // Both sides are in whole pixels, so the scale is not quite the same across and down.
    const whole = await draw(page, { canvas, viewport, transform: [size.width / width, 0, 0, size.height / height, 0, 0] }).whole;
    // What is missing would be lost, and nobody would notice.
    if (!whole) throw new Error(`Page ${index + 1} cannot be drawn whole`);
    const jpeg = await encode(canvas, 'image/jpeg', QUALITY);
    if (!jpeg) throw new Error('The browser could not write the picture');
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width, height };
  } finally {
    freeCanvas(canvas);
    // pdf.js keeps what it decoded for a page until it is told to let go.
    page.cleanup();
  }
}
