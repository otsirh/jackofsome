import { safeSize } from '@jackofsome/image';
import type { Rect, Size } from '../boxes.ts';
import type { Area } from './pixels.ts';

/** Pixels for an inch of the page, as an office scanner makes them: small print stays readable, on paper too. */
const DPI = 200;

/** The pixels that a page is drawn in, from edge to edge. */
export interface Raster extends Size {
  /**
   * Pixels for a point, across the page and down. Both sides are in whole pixels, and a long page is only a few hundred of
   * them wide, so the two differ. All that is put on the picture has to be measured by both: with one for the page and the
   * other for its boxes, a box would end up beside what it covers, and the further down, the more.
   */
  across: number;
  down: number;
}

export function rasterOf({ width, height }: Size): Raster {
  // A very large page gets fewer pixels for an inch: more than this, some browsers cannot draw.
  const size = safeSize({ width: Math.round((width * DPI) / 72), height: Math.round((height * DPI) / 72) });
  return { ...size, across: size.width / width, down: size.height / height };
}

/**
 * How much larger than it was drawn a box comes out on each side, in pixels, before it takes up whole ones. What is on a
 * page does not end exactly where the page says. pdf.js puts a picture on whole pixels and makes a line at least one pixel
 * wide, and a browser draws a letter a little bolder than it is: a letter that ends under the box could show an edge beside
 * it. Each of these goes less far than this. Any more would cost a reader the letter next to the box: in small print a
 * stroke is a pixel and a half wide. Only where a picture is made larger or smaller does it take more (`drawing.ts`).
 */
export const SPARE = 1.35;

/** Every pixel that a box touches, once it is larger by so many of them on each side, as far as the picture goes. */
export function pixelsUnder({ x, y, width, height }: Rect, raster: Raster, spare: number): Area {
  return {
    left: Math.max(0, Math.floor(x * raster.across - spare)),
    top: Math.max(0, Math.floor(y * raster.down - spare)),
    right: Math.min(raster.width, Math.ceil((x + width) * raster.across + spare)),
    bottom: Math.min(raster.height, Math.ceil((y + height) * raster.down + spare)),
  };
}
