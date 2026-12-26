import { describe, expect, test } from 'vitest';
import { paperToTransparent } from '../src/signature/image.ts';

type Color = [red: number, green: number, blue: number];
type Part = (x: number, y: number) => boolean;

const SIZE = 200;
/** A pen that went up and down across the picture. */
const isStroke: Part = (x, y) => x >= 40 && x < 160 && Math.abs(y - 100 - 40 * Math.sin(x / 10)) < 6;

/** A photo in which ink of this colour lies on paper of this brightness, wherever there is some. In a photo, nothing is quite even. */
function photo(ink: Color, paper = 0, isPaper: Part = () => false, isInk = isStroke): ImageData {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let at = 0; at < SIZE * SIZE; at++) {
    const [x, y] = [at % SIZE, Math.floor(at / SIZE)];
    if (!isInk(x, y) && !isPaper(x, y)) continue;
    const off = ((x * 7 + y * 13) % 21) - 10;
    data.set([...(isInk(x, y) ? ink : [paper, paper, paper]).map((channel) => channel + off), 255], at * 4);
  }
  return { data, width: SIZE, height: SIZE } as ImageData;
}
/** The pixels that are solid, or not quite so but there. */
const left = ({ data }: ImageData): string => Array.from({ length: SIZE * SIZE }, (_, at) => (data[at * 4 + 3] === 255 ? '#' : data[at * 4 + 3] ? '+' : '.')).join('').replace(/.{200}/g, '$&\n');

const BLACK: Color = [18, 20, 24];
const everywhere: Part = () => true;
const isSpeck: Part = (x, y) => x === 90 && y >= 100 && y < 103;

describe('the paper goes and the ink stays', () => {
  test.each<[string, number, Part]>([
    ['on a photo of a sheet', 200, everywhere],
    ['on a dark photo', 75, everywhere],
    ['on a sheet that was cut out of its photo, slanting and in poor light', 125, (x, y) => Math.abs(x - 100) + Math.abs(y - 100) < 90],
    ['when some paper was cut out together with the ink', 200, (x, y) => isStroke(x - 9, y) || isStroke(x + 9, y)],
  ])('%s', (_, paper, isPaper) => {
    const image = photo(BLACK, paper, isPaper);
    paperToTransparent(image);
    expect(left(image)).toBe(left(photo(BLACK)));
  });
});

describe('of a photo without ink nothing is left', () => {
  test.each<[string, Color, Part]>([
    ['when nobody has signed the sheet', BLACK, () => false],
    ['when the pencil is hardly darker than the paper', [175, 175, 175], isStroke],
    ['when there is only a speck of dust on the sheet', BLACK, isSpeck],
  ])('%s', (_, ink, isInk) => {
    const image = photo(ink, 200, everywhere, isInk);
    paperToTransparent(image);
    expect(left(image)).not.toMatch(/[#+]/);
  });

  test.each([0, 128, 255])('when all of it has one colour, with a brightness of %i', (shade) => {
    const data = new Uint8ClampedArray(SIZE * SIZE * 4).map((_, at) => (at % 4 === 3 ? 255 : shade));
    const image = { data, width: SIZE, height: SIZE } as ImageData;
    paperToTransparent(image);
    expect(left(image)).not.toMatch(/[#+]/);
  });
});

test('a signature that takes up little of a large sheet is found', () => {
  const isInk: Part = (x, y) => y === 100 && x >= 90 && x < 100;
  const image = photo(BLACK, 200, everywhere, isInk);
  paperToTransparent(image);
  expect(left(image)).toBe(left(photo(BLACK, 0, undefined, isInk)));
});

describe('a signature that comes without paper stays as it is', () => {
  const isStamp: Part = (x, y) => Math.hypot(x - 100, y - 100) < 80 && !isStroke(x, y);
  test.each<[string, Color, Part?]>([
    ['in black', BLACK],
    ['in blue', [28, 50, 150]],
    ['in the light blue of a pen under a lamp', [111, 134, 200]],
    ['as a stamp that is full of colour', [140, 40, 120], isStamp],
    ['when it is hardly more than a speck', BLACK, isSpeck],
  ])('%s', (_, ink, isInk) => {
    const image = photo(ink, 0, undefined, isInk);
    paperToTransparent(image);
    expect(left(image)).toBe(left(photo(ink, 0, undefined, isInk)));
  });
});
