import type { Component, Frame, Rows } from './jpeg.ts';

/**
 * A JPEG is stored in blocks of 8 by 8 pixels, and its edge may be within the last ones. A program that saves a picture
 * fills those up with the last pixels that are seen. But if the picture was cut without being saved anew, what was cut off
 * is still there: up to 15 rows of it, which is enough for a line of small print. However pale that is, it can be made out
 * again. So it does not count whether a block looks filled up, but whether a program that fills it up can have stored it.
 */

/** The last column and the last row of a block. */
const LAST = 7;

/**
 * From which column and which row on all pixels of a block are the same, if it was filled up. Null if the picture does not
 * end within it or in front of it.
 */
export function filledFrom({ width, height }: Frame, { seen, all }: Component, at: number): Rows | null {
  // Where a color is stored more coarsely, some programs go on with the last pixel first, and then take the mean of each two.
  // The last mean that is seen has another pixel in it, so only those behind it are the same.
  const from = (seen: number, pixels: number, block: number) => Math.min(LAST, Math.max(0, (seen < pixels ? seen : seen - 1) - block * 8));
  const [across, down] = [from(seen.across, width, at % all.across), from(seen.down, height, Math.floor(at / all.across))];
  return across < LAST || down < LAST ? { across, down } : null;
}

/** Where in a block each of its values belongs, in the order in which they are stored: from the coarsest wave to the finest. */
const PLACES = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];
const sum = (values: number[]) => values.reduce((before, value) => before + value, 0);

/** A block is stored as the waves that it is made of. Eight pixels along a side are eight of them, from a flat one to the finest. This is how high each is at each pixel. */
const WAVES = EIGHT.map((wave) => EIGHT.map((at) => Math.cos(((2 * at + 1) * wave * Math.PI) / 16) / (wave === 0 ? Math.sqrt(8) : 2)));

/**
 * What becomes of the waves if all pixels from a certain one on get the same color, which is the mean of what they had. First
 * comes the number of that pixel, then a wave, and then how much of each of the eight goes into that one.
 */
const EVENED = EIGHT.map((from) => WAVES.map((one) => WAVES.map((other) =>
  sum(one.slice(0, from).map((height, at) => height * other[at]!)) + (sum(one.slice(from)) * sum(other.slice(from))) / (8 - from))));

/** Does that in each column, or in each row. */
function even(waves: Float64Array, from: number, isColumn: boolean): Float64Array {
  if (from === LAST) return waves;
  return waves.map((_, at) => {
    const [x, y] = [at & 7, at >> 3];
    const parts = EVENED[from]![isColumn ? y : x]!;
    let height = 0;
    for (let other = 0; other < 8; other++) height += parts[other]! * waves[isColumn ? other * 8 + x : y * 8 + other]!;
    return height;
  });
}

/** Every program rounds a little on its way to the values. */
const ROUNDING = 0.5;
/** Of 128,000 blocks that programs had filled up, the slowest was through after 103. */
const ROUNDS = 300;

/**
 * Whether a block may come from a program that filled it up from this column and this row on. The values are in the order in
 * which they are stored, and so are the steps in which they were counted. The first value may be left out. It is the color of
 * the block as a whole, and that says nothing of its rows.
 *
 * What a value was before is not known to the last bit. Most programs take the nearest step, and some drop what is less than
 * a whole one, or that one too where it saves bytes. So it was half a step less at most, or a whole one more. The question is
 * whether there is a block within these limits whose last rows and columns are the same. Going back and forth between the two
 * finds it: make them the same, put back within its limits what has left them, and again.
 */
export function isFilledUp(values: Int32Array, steps: Uint8Array, from: Rows): boolean {
  const [lowest, highest] = [new Float64Array(64), new Float64Array(64)];
  let waves = new Float64Array(64);
  PLACES.forEach((place, at) => {
    const step = steps[at]!;
    const value = (waves[place] = values[at]! * step);
    lowest[place] = value - (value > 0 ? step / 2 : step);
    highest[place] = value + (value < 0 ? step / 2 : step);
  });
  for (let round = 0; round < ROUNDS; round++) {
    const evened = even(even(waves, from.down, true), from.across, false);
    if (evened.every((wave, at) => wave >= lowest[at]! - ROUNDING && wave <= highest[at]! + ROUNDING)) return true;
    waves = evened.map((wave, at) => Math.min(highest[at]!, Math.max(lowest[at]!, wave)));
  }
  return false;
}
