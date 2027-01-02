import type { Box } from '../copy/geometry.ts';

/**
 * A box in whole numbers, for a font file to say how large its letters are. It never begins right at the line on which they stand:
 * the Mac's own viewer takes this 0 for no number at all, and then finds nothing in any text that is written with the font.
 */
export const limitsOf = ([left, bottom, right, top]: Box): number[] => [Math.floor(left), Math.floor(bottom) || -1, Math.ceil(right), Math.ceil(top)];

/** The smallest box around all of these. Without any it is a point. */
export function around(boxes: Iterable<Box | undefined>): Box {
  const all: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const box of boxes) if (box) for (const side of [0, 1, 2, 3] as const) all[side] = Math[side < 2 ? 'min' : 'max'](all[side], box[side]);
  return all[0] === Infinity ? [0, 0, 0, 0] : all;
}
