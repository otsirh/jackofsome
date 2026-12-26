import { afterEach, expect, test, vi } from 'vitest';
import { ReadBackError } from '../src/readback.ts';
import { CanvasLimitError, drawCanvas, drawScaled, encode, fitWithin, halvings, isBlank, isSeeThrough, safeSize, sizeThatFits, type Size } from '../src/scale.ts';
import { pageIn } from './page.ts';

afterEach(() => void vi.unstubAllGlobals());

test('the longer side comes down to the limit and the other follows', () => {
  expect(fitWithin({ width: 4032, height: 3024 }, 1600)).toEqual({ width: 1600, height: 1200 });
  expect(fitWithin({ width: 3024, height: 4032 }, 1600)).toEqual({ width: 1200, height: 1600 });
  expect(fitWithin({ width: 1000, height: 1000 }, 333)).toEqual({ width: 333, height: 333 });
});

test('an image is never enlarged', () => {
  expect(fitWithin({ width: 800, height: 600 }, 1600)).toEqual({ width: 800, height: 600 });
  expect(fitWithin({ width: 800, height: 600 }, 800)).toEqual({ width: 800, height: 600 });
});

test('a long thin image keeps at least one pixel across', () => {
  expect(fitWithin({ width: 10_000, height: 3 }, 100)).toEqual({ width: 100, height: 1 });
});

test('a picture that every browser can draw is left as it is', () => {
  expect(safeSize({ width: 4032, height: 3024 })).toEqual({ width: 4032, height: 3024 });
  expect(safeSize({ width: 4096, height: 4096 })).toEqual({ width: 4096, height: 4096 });
  expect(safeSize({ width: 16_383, height: 1024 })).toEqual({ width: 16_383, height: 1024 });
});

test('a picture with more pixels than a phone draws comes down to what it does', () => {
  // What recent iPhones take by default.
  const { width, height } = safeSize({ width: 5712, height: 4284 });
  expect(width * height).toBeLessThanOrEqual(4096 * 4096);
  expect(width * height).toBeGreaterThan(4096 * 4096 * 0.999);
  expect(width / height).toBeCloseTo(5712 / 4284, 3);
  expect(safeSize({ width: 8192, height: 8192 })).toEqual({ width: 4096, height: 4096 });
});

test('a picture longer than WebP allows comes down to its longest side', () => {
  expect(safeSize({ width: 70_000, height: 4 })).toEqual({ width: 16_383, height: 1 });
  expect(safeSize({ width: 500, height: 20_000 })).toEqual({ width: 410, height: 16_383 });
});

test('a large reduction goes by halves, for as long as more is left after one', () => {
  expect(halvings({ width: 4032, height: 3024 }, { width: 1000, height: 750 })).toEqual([{ width: 2016, height: 1512 }, { width: 1008, height: 756 }]);
  // The last halving is the drawing at the size wanted itself.
  expect(halvings({ width: 4032, height: 3024 }, { width: 1008, height: 756 })).toEqual([{ width: 2016, height: 1512 }]);
  expect(halvings({ width: 101, height: 51 }, { width: 10, height: 5 })).toEqual([{ width: 51, height: 26 }, { width: 26, height: 13 }, { width: 13, height: 7 }]);
  expect(halvings({ width: 5, height: 5 }, { width: 1, height: 1 })).toEqual([{ width: 3, height: 3 }, { width: 2, height: 2 }]);
});

test('half the way down or less needs no step in between', () => {
  expect(halvings({ width: 4032, height: 3024 }, { width: 4032, height: 3024 })).toEqual([]);
  expect(halvings({ width: 4032, height: 3024 }, { width: 2017, height: 1513 })).toEqual([]);
  expect(halvings({ width: 4032, height: 3024 }, { width: 2016, height: 1512 })).toEqual([]);
  expect(halvings({ width: 1, height: 1 }, { width: 1, height: 1 })).toEqual([]);
});

test('a half that a phone could not draw is left out', () => {
  // Too many pixels, and then too long a side.
  expect(halvings({ width: 11_648, height: 8736 }, { width: 2000, height: 1500 })).toEqual([{ width: 2912, height: 2184 }]);
  expect(halvings({ width: 40_000, height: 3000 }, { width: 4000, height: 300 })).toEqual([{ width: 10_000, height: 750 }, { width: 5000, height: 375 }]);
});

test('a picture longer than its format has room for is refused, not cut short', async () => {
  // Nothing of a canvas but its size is looked at before the answer.
  const canvas = (width: number, height: number) => ({ width, height }) as HTMLCanvasElement;
  expect(await encode(canvas(40_000, 10), 'image/webp')).toBeNull();
  expect(await encode(canvas(10, 16_384), 'image/webp')).toBeNull();
  expect(await encode(canvas(65_501, 10), 'image/jpeg')).toBeNull();
});

const faithful = (drawn: number) => drawn;
/** More pixels than an older iPhone has room for on a canvas. */
const photo = { width: 6000, height: 4000 } as ImageBitmap;
const PHONE = 4096 * 4096;

test('a large picture is drawn in a browser that adds noise to what a page reads back', () => {
  // Safari, guarding against fingerprinting, reads a solid black pixel back a little see-through.
  pageIn((drawn) => drawn - 3);
  expect(drawScaled(photo, photo)).toMatchObject({ width: 6000, height: 4000 });
});

test('a picture is refused when the canvas stays empty', () => {
  pageIn(faithful, PHONE);
  expect(() => drawScaled(photo, photo)).toThrow(CanvasLimitError);
  const safe = safeSize(photo);
  expect(drawScaled(photo, safe)).toMatchObject(safe);
});

test('and so is a small one, should a browser have no room even for that', () => {
  pageIn(faithful, 1000);
  expect(() => drawScaled(photo, safeSize(photo))).toThrow(CanvasLimitError);
  expect(() => drawCanvas({ width: 50, height: 40 }, () => {})).toThrow(CanvasLimitError);
});

test('where the page may not read its canvases, that is why, and not the size', () => {
  pageIn(() => 0);
  expect(() => drawScaled(photo, photo)).toThrow(ReadBackError);
});

test('nothing is left on the canvas of the pixel that was tried', () => {
  pageIn(faithful);
  const canvas = drawCanvas({ width: 50, height: 40 }, () => {});
  expect([...canvas.getContext('2d')!.getImageData(49, 39, 1, 1).data]).toEqual([0, 0, 0, 0]);
});

/** A canvas of this size, as solid at every pixel as this says, and how many pixels were read from it at a time. */
function drawing({ width, height }: Size, solid: (x: number, y: number) => number) {
  const read: number[] = [];
  const getImageData = (_left: number, top: number, across: number, down: number) => {
    read.push(across * down);
    const data = new Uint8ClampedArray(across * down * 4);
    for (let at = 0; at < across * down; at++) data[at * 4 + 3] = solid(at % across, top + Math.floor(at / across));
    return { data };
  };
  return { context: { canvas: { width, height }, getImageData } as unknown as CanvasRenderingContext2D, read };
}

test('one pixel is enough to make a picture see-through, wherever it is', () => {
  pageIn(faithful);
  // So wide that every two rows are read by themselves, and the last one alone.
  const size = { width: 2 ** 19, height: 5 };
  expect(isSeeThrough(drawing(size, () => 255).context)).toBe(false);
  for (const [left, top] of [[0, 0], [2 ** 19 - 1, 1], [1000, 2], [0, 3], [2 ** 19 - 1, 4]] as const) {
    expect(isSeeThrough(drawing(size, (x, y) => (x === left && y === top ? 128 : 255)).context), `at ${left}, ${top}`).toBe(true);
  }
});

test('the noise that a browser adds to what a page reads back does not', () => {
  pageIn(faithful);
  const size = { width: 400, height: 300 };
  // Safari, guarding against fingerprinting, takes up to three steps off a solid pixel.
  expect(isSeeThrough(drawing(size, (x) => 255 - (x % 4)).context)).toBe(false);
  expect(isSeeThrough(drawing(size, () => 251).context)).toBe(true);
});

test('nor does it make a picture of a blank canvas, but the faintest pixel does', () => {
  pageIn(faithful);
  const size = { width: 2 ** 19, height: 5 };
  expect(isBlank(drawing(size, (x) => x % 4).context)).toBe(true);
  for (const [left, top] of [[0, 0], [1000, 2], [2 ** 19 - 1, 4]] as const) {
    expect(isBlank(drawing(size, (x, y) => (x === left && y === top ? 4 : 0)).context), `at ${left}, ${top}`).toBe(false);
  }
});

test('to find that out, no second picture as large as the first has to fit in memory', () => {
  pageIn(faithful);
  // A photo of twelve megapixels.
  const { context, read } = drawing({ width: 4032, height: 3024 }, () => 255);
  isSeeThrough(context);
  expect(Math.max(...read)).toBeLessThan((4032 * 3024) / 10);
  expect(read.reduce((sum, pixels) => sum + pixels)).toBe(4032 * 3024);
});

test('a canvas on the screen gets every pixel it asks for, or a safe size where there is no room for them', () => {
  // A long screenshot on the screen of a phone.
  const long = { width: 1110, height: 18_974 };
  pageIn(faithful);
  expect(sizeThatFits(long)).toEqual(long);
  pageIn(faithful, PHONE);
  expect(sizeThatFits(long)).toEqual(safeSize(long));
  expect(sizeThatFits({ width: 1110, height: 14_231 })).toEqual({ width: 1110, height: 14_231 });
});

test('that is asked while the page is being drawn, so it must not throw where a canvas may not be read', () => {
  const long = { width: 1110, height: 18_974 };
  pageIn(() => 0);
  expect(sizeThatFits(long)).toEqual(safeSize(long));
});
