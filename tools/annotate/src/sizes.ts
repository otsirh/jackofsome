import type { Size } from '@jackofsome/image';
import { fontSize } from './shapes.ts';

/** Stroke widths for an image 1200 pixels wide; larger images get proportionally thicker ones. */
export const SIZES = [2.5, 4, 7] as const;

/** How large marks are on an image, or on the part of it that a crop has left. */
export interface Sizing {
  /** What their three sizes are multiples of. */
  unit: number;
  /** How many pixels of the screen it is for. Of a phone that was turned, those of the narrower side. */
  room: number;
}

/**
 * The three sizes that a mark can have, in pixels of the image. It keeps the unit that it was made with, whatever part of the
 * image is seen later. So "Thick" is thicker than "Medium" for every mark, and those that were alike can be alike again.
 */
export const sizesOf = ({ unit }: Pick<Sizing, 'unit'>): number[] => SIZES.map((width) => width * unit);

export function sizingOf({ width, height }: Size, room: number): Sizing {
  const natural = Math.min(5, Math.max(0.6, Math.max(width, height) / 1200));
  const shownAt = Math.min(1, room / width);
  // On a small screen also enough for medium text to be readable there.
  return { unit: Math.max(natural, 17 / fontSize({ size: SIZES[1] }) / shownAt), room };
}

/**
 * What is left after a crop has the sizes that it would have as an image of its own. But if they are hardly any smaller, they
 * stay as they were: marks that differ only a little look like a mistake.
 */
export function sizingAfterCrop(left: Size, room: number, before: Sizing): Sizing {
  const own = sizingOf(left, Math.min(room, before.room));
  return own.unit > 0.75 * before.unit ? { ...own, unit: before.unit } : own;
}
