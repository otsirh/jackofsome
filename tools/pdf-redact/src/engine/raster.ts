import { isSafe, safeSize } from '@jackofsome/image';
import type { Beyond, Rect, Size } from '../boxes.ts';
import { common, type Area } from './pixels.ts';

/** Pixels for an inch of the page, as an office scanner makes them: small print stays readable, on paper too. */
const DPI = 200;

/**
 * How many a page can have in all: eight times what every browser can draw at once. That is enough for the longest page there
 * can be, 200 inches, if it is no wider than 16, and for a sheet of A0 twice. Who opens the file needs the room for all of them.
 */
const MOST = 8 * 4096 * 4096;

/**
 * Where a page is drawn in several parts, each begins so many pixels after the one before it. That is few enough at a time for
 * a phone. And it is a multiple of 16: a JPEG keeps its pixels in blocks of that size at most, and so the pixels that two parts
 * share come out the same in both.
 */
const STEP = 2800;

/**
 * By how many pixels a part goes on under the next one. If they only touched, a program that shows the page smaller would mix
 * the last pixels of both with the white of the paper, and a light line would run through.
 */
const UNDER = 64;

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

/**
 * The pixels for a page of this size, in points. If they are too many for one picture, as many as fit into one come after them:
 * on some pages there is something that cannot be drawn part by part (`drawing.ts`).
 */
export function rastersOf({ width, height }: Size): Raster[] {
  // A very large page gets fewer pixels for an inch.
  const dots = Math.min(DPI / 72, Math.sqrt(MOST / (width * height)));
  const full = { width: Math.max(1, Math.round(width * dots)), height: Math.max(1, Math.round(height * dots)) };
  return (isSafe(full) ? [full] : [full, safeSize(full)]).map((size) => ({ ...size, across: size.width / width, down: size.height / height }));
}

/** The parts that a page is drawn and saved in, each on top of the one before it. Only one, if every browser can draw all of it at once. */
export function partsOf({ width, height }: Size): Area[] {
  if (isSafe({ width, height })) return [{ left: 0, top: 0, right: width, bottom: height }];
  return cuts(height).flatMap(([top, bottom]) => cuts(width).map(([left, right]) => ({ left, top, right, bottom })));
}

const cuts = (length: number) =>
  Array.from({ length: Math.max(1, Math.ceil((length - UNDER) / STEP)) }, (_, index) => [index * STEP, Math.min(length, (index + 1) * STEP + UNDER)] as const);

/**
 * How much larger than it was drawn a box comes out on each side, in pixels, before it takes up whole ones. What is on a
 * page does not end exactly where the page says. pdf.js puts a picture on whole pixels and makes a line at least one pixel
 * wide, and a browser draws a letter a little bolder than it is: a letter that ends under the box could show an edge beside
 * it. Each of these goes less far than this. Any more would cost a reader the letter next to the box: in small print a
 * stroke is a pixel and a half wide. Only where a picture is made larger or smaller does it take more (`drawing.ts`).
 */
export const SPARE = 1.35;

/** Every pixel that a box touches, once it is larger by so many of them on each side, as far as the picture goes. */
export function pixelsUnder(box: Rect, raster: Raster, spare: number): Area {
  return common(pixelsAround(box, raster, spare), { left: 0, top: 0, right: raster.width, bottom: raster.height });
}

/** The same with those beyond the edges of the picture, as if it went on there. */
export function pixelsAround({ x, y, width, height }: Rect, raster: Raster, spare: number): Area {
  return {
    left: Math.floor(x * raster.across - spare),
    top: Math.floor(y * raster.down - spare),
    right: Math.ceil((x + width) * raster.across + spare),
    bottom: Math.ceil((y + height) * raster.down + spare),
  };
}

/** The numbers of an edge between two pixels are rounded, by far less than this. It touches only the pixels on its own side. */
const ROUNDED = 1e-6;

/** Every pixel in which something hidden could show that reaches so many of them beyond its own edges. */
export const pixelsWith = ({ hidden, seen }: Beyond, raster: Raster, reach: number): Area => common(pixelsAround(hidden, raster, reach), pixelsOf(seen, raster));

/** Every pixel that has anything of a part of the page in it. */
export const pixelsOf = (part: Rect, raster: Raster): Area => pixelsUnder(part, raster, -ROUNDED);
