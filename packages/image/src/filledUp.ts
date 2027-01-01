import type { Component, Rows } from './jpeg.ts';

/**
 * A JPEG is stored in blocks of 8 by 8 pixels, and its edge may be within the last ones. A program that saves a picture
 * fills those up with the last pixels that are seen. But if the picture was cut without being saved anew, what was cut off
 * is still there: up to 15 rows of it, which is enough for a line of small print. However pale that is, it can be made out
 * again. So it does not count whether a block looks filled up, but whether a program that fills it up can have stored it.
 *
 * That is asked of all blocks at once that a component has in a unit of the picture. Of some of them nothing may be seen,
 * and a bar code in there is the same in every row as well, but not the same as the last row that is seen.
 */

/** Whether a block belongs to a unit that goes over an edge. */
export const isOverEdge = ({ all, inUnit, seen }: Component, at: number) =>
  (seen.across < all.across * 8 && at % all.across >= all.across - inUnit.across) || (seen.down < all.down * 8 && at >= (all.down - inUnit.down) * all.across);

/** Says of each unit that goes over an edge whether a program can have filled it up. It is given what is stored in the blocks, by their places, and in which steps. */
export function* areFilledUp(component: Component, blocks: Map<number, Int32Array>, steps: Uint8Array): Generator<boolean, void> {
  const { all, inUnit } = component;
  for (let down = 0; down < all.down; down += inUnit.down) {
    for (let across = 0; across < all.across; across += inUnit.across) {
      if (isOverEdge(component, down * all.across + across)) yield isFilledUp(component, blocks, steps, { across, down });
    }
  }
}

/** Where in a block each of its values belongs, in the order in which they are stored: from the coarsest wave to the finest. */
const PLACES = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];
/** A block is stored as the waves that it is made of. Eight pixels along a side are eight of them, from a flat one to the finest. This is how high each is at each pixel. */
const WAVES = EIGHT.map((wave) => EIGHT.map((pixel) => Math.cos(((2 * pixel + 1) * wave * Math.PI) / 16) / (wave === 0 ? Math.sqrt(8) : 2)));
const PIXELS = EIGHT.map((pixel) => EIGHT.map((wave) => WAVES[wave]![pixel]!));

/** Turns waves into pixels, or pixels into waves, along one side of their blocks. In a row the next one is the next in the list, and in a column it is a whole row further. */
function turn(from: Float64Array, next: number, heights: number[][]): Float64Array {
  const turned = new Float64Array(from.length);
  for (let at = 0; at < from.length; at++) {
    const inBlock = Math.floor(at / next) & 7;
    const first = at - inBlock * next;
    for (let other = 0; other < 8; other++) turned[at]! += heights[inBlock]![other]! * from[first + other * next]!;
  }
  return turned;
}

/** Every program rounds a little on its way to the values. This is enough for Apple's too, which does so the most. */
const ROUNDING = 1;
/** Of 555,000 units that programs had filled up, the slowest was through after 58. */
const ROUNDS = 300;

/**
 * Whether a program that goes on with the last pixels can have stored the unit that begins with this block.
 *
 * What a value was before is not known to the last bit. Most programs take the nearest step, so it was half a step more or
 * less. The question is whether there is a picture within these limits whose last rows and columns are the same. Going back
 * and forth between the two finds it: make them the same, put back within its limits what has left them, and again.
 */
function isFilledUp({ all, alone, inUnit, seen, firsts }: Component, blocks: Map<number, Int32Array>, steps: Uint8Array, { across, down }: Rows): boolean {
  const places = Array.from({ length: inUnit.across * inUnit.down }, (_, at) => (down + Math.floor(at / inUnit.across)) * all.across + across + (at % inUnit.across));
  // Of these something is seen.
  const shown = { across: Math.min(inUnit.across, alone.across - across), down: Math.min(inUnit.down, alone.down - down) };
  // Many programs store nothing in the others: no waves, and the color of the block before.
  const isAnyUsed = places.some((place, at) => {
    const values = at % inUnit.across >= shown.across || at >= shown.down * inUnit.across ? blocks.get(place) : null;
    return values && (firsts![place] !== firsts![places[at - 1]!] || values.some((value) => value !== 0));
  });
  const size = isAnyUsed ? inUnit : shown;
  // One of those programs is mozjpeg. To save bytes it leaves out up to a whole step, and so that letters have fewer shadows
  // around them it makes the white there brighter than white.
  const most = isAnyUsed ? 0.5 : 1;
  const limit = (pixel: number) => (isAnyUsed ? Math.min(127, Math.max(-128, pixel)) : pixel);

  const width = size.across * 8;
  const length = width * size.down * 8;
  const [lowest, highest] = [new Float64Array(length), new Float64Array(length)];
  let waves = new Float64Array(length);
  for (let at = 0; at < size.across * size.down; at++) {
    const [x, y] = [at % size.across, Math.floor(at / size.across)];
    const place = places[y * inUnit.across + x]!;
    const values = blocks.get(place)!;
    PLACES.forEach((to, index) => {
      const step = steps[index]!;
      const value = (index === 0 ? firsts![place]! : values[index]!) * step;
      const wave = (y * 8 + (to >> 3)) * width + x * 8 + (to & 7);
      waves[wave] = value;
      lowest[wave] = value - step * (value > 0 ? 0.5 : most);
      highest[wave] = value + step * (value < 0 ? 0.5 : most);
    });
  }

  /** For each pixel the one that it has to be the same as: itself, or the last one in front of it that is seen. */
  const last = Uint16Array.from({ length }, (_, at) => Math.min(Math.floor(at / width), seen.down - 1 - down * 8) * width + Math.min(at % width, seen.across - 1 - across * 8));
  const counts = new Uint16Array(length);
  for (const from of last) counts[from]!++;
  for (let round = 0; round < ROUNDS; round++) {
    const sums = new Float64Array(length);
    turn(turn(waves, 1, PIXELS), width, PIXELS).forEach((pixel, at) => (sums[last[at]!]! += pixel));
    const pixels = Float64Array.from(last, (from) => limit(sums[from]! / counts[from]!));
    const evened = turn(turn(pixels, 1, WAVES), width, WAVES);
    if (evened.every((wave, at) => wave >= lowest[at]! - ROUNDING && wave <= highest[at]! + ROUNDING)) return true;
    waves = evened.map((wave, at) => Math.min(highest[at]!, Math.max(lowest[at]!, wave)));
  }
  return false;
}
