import { expect, test } from 'vitest';
import type { Pixels } from '../src/engine/pictures.ts';
import { shrink } from '../src/engine/shrink.ts';
import { noise } from './helpers.ts';

const bare = (width: number, height: number, components: Pixels['components'], bytes: Uint8Array | number[], mask?: Pixels['mask']): Pixels =>
  ({ width, height, components, form: 'samples', bytes: Uint8Array.from(bytes), mask });

test('a picture that keeps its size keeps its samples', () => {
  const samples = noise(20 * 10 * 3);
  expect(shrink(bare(20, 10, 3, samples), { width: 20, height: 10 })).toEqual(samples);
});

test('every new pixel is the average of the old ones in its place, each part of a pixel for itself', () => {
  expect([...shrink(bare(4, 2, 1, [0, 10, 100, 200, 20, 30, 100, 0]), { width: 2, height: 1 })]).toEqual([15, 100]);
  expect([...shrink(bare(2, 1, 3, [0, 100, 200, 50, 200, 0]), { width: 1, height: 1 })]).toEqual([25, 150, 100]);
  // Three pixels made into two: each new one takes one whole and half of the one in the middle.
  expect([...shrink(bare(3, 1, 1, [0, 90, 240]), { width: 2, height: 1 })]).toEqual([30, 190]);
});

test('no pixel is lost or counted twice, whatever the two sizes are', () => {
  const samples = noise(97 * 61, 5).map((value) => value % 200);
  const average = (bytes: Uint8Array) => bytes.reduce((sum, value) => sum + value, 0) / bytes.length;
  for (const [width, height] of [[96, 60], [70, 44], [48, 31], [13, 7], [1, 1]] as const) {
    const small = shrink(bare(97, 61, 1, samples), { width, height });
    expect(small.length).toBe(width * height);
    expect(Math.abs(average(small) - average(samples)), `${width} by ${height}`).toBeLessThan(0.6);
  }
  // Flat stays flat to the last pixel, white as well as black.
  for (const shade of [0, 1, 254, 255]) {
    const flat = shrink(bare(97, 61, 4, new Uint8Array(97 * 61 * 4).fill(shade)), { width: 41, height: 29 });
    expect([...new Set(flat)]).toEqual([shade]);
  }
});

// ------------------------------------------------- seen through a mask

/** A red square of 20 by 20 in the middle of a picture of 40 by 40. Around it is black that nobody sees. */
const square = (inside: (x: number, y: number) => number) => {
  const red = new Uint8Array(40 * 40 * 3);
  const solid = new Uint8Array(40 * 40);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    solid[y * 40 + x] = inside(x, y);
    if (solid[y * 40 + x]) red.set([200, 30, 40], (y * 40 + x) * 3);
  }
  return { red, solid };
};
const colors = (samples: Uint8Array) => new Set(Array.from({ length: samples.length / 3 }, (_, at) => samples.subarray(at * 3, at * 3 + 3).join()));

test('what is hidden behind a mask does not come out as a rim around what is seen', () => {
  const { red, solid } = square((x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? 255 : 0));
  // By three the edges of the square fall into the middle of new pixels.
  const plain = shrink(bare(40, 40, 3, red), { width: 13, height: 13 });
  expect(colors(plain).size).toBeGreaterThan(3);
  const small = shrink(bare(40, 40, 3, red, { width: 40, height: 40, bytes: solid }), { width: 13, height: 13 });
  // Not even in what is not seen: a JPEG and a reader mix it with its neighbours.
  expect(colors(small)).toEqual(new Set(['200,30,40']));
});

test('that holds at the same size, and for a mask of another size than the picture', () => {
  const { red, solid } = square((x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? 255 : 0));
  expect(colors(shrink(bare(40, 40, 3, red, { width: 40, height: 40, bytes: solid }), { width: 40, height: 40 }))).toEqual(new Set(['200,30,40']));
  const coarse = new Uint8Array(16).map((_, at) => ([5, 6, 9, 10].includes(at) ? 255 : 0));
  expect(colors(shrink(bare(40, 40, 3, red, { width: 4, height: 4, bytes: coarse }), { width: 20, height: 20 }))).toEqual(new Set(['200,30,40']));
});

test('a pixel that shows by no more than a hair takes after its neighbours, and one that shows a little keeps its own colour', () => {
  const { red, solid } = square((x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? 255 : 0));
  // Noise all around the square, as in a mask that is a JPEG itself. Farther to the left there is a black shadow, and that one is meant.
  const bytes = solid.map((share, at) => share || (at % 40 < 5 ? 40 : at % 4));
  const same = shrink(bare(40, 40, 3, red, { width: 40, height: 40, bytes }), { width: 40, height: 40 });
  const redIn = (column: number) => Array.from({ length: 20 }, (_, y) => same[((y + 10) * 40 + column) * 3]!);
  for (const column of [9, 10, 29, 30, 31]) expect(Math.min(...redIn(column)), `column ${column}`).toBeGreaterThan(170);
  expect(new Set(redIn(4))).toEqual(new Set([0]));
});

test('a pixel counts for as much as it is seen', () => {
  // A white one that is seen in full next to a black one of which a quarter shows.
  const pixels = bare(2, 1, 1, [255, 0], { width: 2, height: 1, bytes: Uint8Array.from([255, 85]) });
  expect([...shrink(pixels, { width: 1, height: 1 })]).toEqual([Math.round((255 * 255) / 340)]);
});

test('where nothing is seen far and wide, a picture of nothing comes out without fail', () => {
  expect(shrink(bare(9, 5, 3, noise(135), { width: 9, height: 5, bytes: new Uint8Array(45) }), { width: 4, height: 2 }).length).toBe(24);
});
