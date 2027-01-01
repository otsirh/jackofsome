import type { Box } from '../copy/geometry.ts';

/** The smallest box around all of these. Without any it is a point. */
export function around(boxes: Iterable<Box | undefined>): Box {
  const all: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const box of boxes) if (box) for (const side of [0, 1, 2, 3] as const) all[side] = Math[side < 2 ? 'min' : 'max'](all[side], box[side]);
  return all[0] === Infinity ? [0, 0, 0, 0] : all;
}
