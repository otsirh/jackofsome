import { fitWithin, type Size } from '@jackofsome/image';
import { isReadInPieces, unitOnSheet } from '@jackofsome/pdf/sheet';

/** In points. */
const A4 = { short: 595.28, long: 841.89 };

/** For an inch of the paper: small print stays readable, and ten photos still fit in an email. */
const DPI = 188;
/** So many of them are as long as A4. */
export const LONGEST_SIDE = 2200;

/** How many pixels the longer side of a picture of this shape is worth. Of a long one, such as a screenshot of a whole chat, it counts how many are across it. */
export function longestFor({ width, height }: Size): number {
  return Math.max(LONGEST_SIDE, Math.round(Math.max(width, height) * unitOnSheet(width, height) * DPI));
}

/** The pixels that a picture keeps among the pages. */
export const pixelsFor = (size: Size): Size => fitWithin(size, longestFor(size));

/**
 * The page that a picture goes on, in points: A4, upright or on its side. On that a picture that is read in pieces would be a
 * strip a finger wide. So its page is as wide as A4, and as long as it takes.
 */
export function paperFor({ width, height }: Size): Size {
  const long = isReadInPieces(width, height) ? (A4.short * Math.max(width, height)) / Math.min(width, height) : A4.long;
  return width > height ? { width: long, height: A4.short } : { width: A4.short, height: long };
}
