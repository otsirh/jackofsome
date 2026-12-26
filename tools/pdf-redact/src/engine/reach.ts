import { isSafe } from '@jackofsome/image';
import type { Size } from '../boxes.ts';
import { SPARE } from './raster.ts';

/**
 * How far from its place something can show, in pixels, across and down: from the middle of a pixel to the nearest edge of
 * the farthest thing that has a part in it. For a pixel that is all of one thing, that edge is half a pixel behind its middle.
 */
export type Reach = [across: number, down: number];

/** How something is drawn: from its own pixels to those that it is drawn in. */
export interface Drawing {
  /** Where one pixel to the right goes, and one pixel down, as a canvas has them. */
  matrix: { a: number; b: number; c: number; d: number };
  /** The browser is to mix the pixels that lie next to each other. */
  isSmooth: boolean;
  /** Each of its edges falls between two pixels. */
  isOnPixels: boolean;
}

/**
 * How far a dot of a picture can show once it is drawn. For each new pixel a browser looks at its middle, and takes what lies
 * there, half a pixel of the picture in each direction, or mixes in what lies next to it, which is one pixel in each direction.
 */
export function reachOf([across, down]: Reach, { matrix: { a, b, c, d }, isSmooth, isOnPixels }: Drawing): Reach {
  // Firefox mixes pixels to make a picture smaller, whether it is to be smooth or not. But only in the direction in which it
  // gets smaller: one dot of a gradient may be as wide as the page, and a box over a part of it must not become as wide.
  const more = (scale: number) => (isSmooth || scale < 1 ? 1 : 0.5);
  // Pixel on pixel there is nothing to mix.
  const byX = across + (isOnPixels && Math.abs(a + b) === 1 ? 0 : more(Math.hypot(a, b)));
  const byY = down + (isOnPixels && Math.abs(c + d) === 1 ? 0 : more(Math.hypot(c, d)));
  return [Math.abs(a) * byX + Math.abs(c) * byY, Math.abs(b) * byX + Math.abs(d) * byY];
}

/** In one direction at least. */
export const isLarger = ({ a, b, c, d }: Drawing['matrix']) => Math.hypot(a, b) > 1 || Math.hypot(c, d) > 1;

/**
 * How far a dot can show in a picture as pdf.js has it from the file. A very large one, for which some browsers have no room,
 * it has already made smaller by then: by more than two times, in two steps, which mix a little more than one pixel of what
 * is left. It does not say so. But one that would be safe in every browser at 2.4 times the size has never been larger.
 */
export function reachIn({ width, height }: Size): Reach {
  return isSafe({ width: width * 2.4, height: height * 2.4 }) ? [-0.5, -0.5] : [1.1, 1.1];
}

/** How far letters and lines show by themselves: every box is larger by this, and the middle of the first pixel beside it is half a pixel away. */
export const REACH = SPARE + 0.5;
