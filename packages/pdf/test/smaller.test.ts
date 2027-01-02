import { afterEach, expect, test, vi } from 'vitest';
import { promise, several } from '../../kit/test/promise.ts';
import { average, makeSmaller, type Samples } from '../src/smaller.ts';

const [STENCIL, BITS, RGB, RGBA] = [0, 1, 2, 3];

/** One dot of a picture, in red, green, blue and how much is there. */
function dotOf({ data, width, kind }: Samples, isReversed: boolean, x: number, y: number): number[] {
  if (kind < RGB) {
    const isSet = ((data[y * Math.ceil(width / 8) + (x >> 3)] ?? 0) & (0x80 >> (x & 7))) !== 0;
    return kind === STENCIL ? [0, 0, 0, isSet === isReversed ? 255 : 0] : [...Array(3).fill(isSet === isReversed ? 0 : 255), 255];
  }
  const at = (y * width + x) * (kind + 1);
  return [0, 1, 2, 3].map((part) => (part === 3 && kind === RGB ? 255 : data[at + part] ?? 0));
}

promise('each dot of a picture that is made smaller is as much as all the dots that it stands for', {
  rounds: 300,
  make: (next) => {
    const [width, height, kind] = [1 + next(40), 1 + next(12), next(RGBA + 1)];
    const length = (kind < RGB ? Math.ceil(width / 8) : width * (kind + 1)) * height;
    // Damaged files end too soon.
    const samples = several(next, length, () => next(256), next(4) === 0 ? 0 : length);
    return { width, height, kind, samples, across: 1 + next(9), down: 1 + next(9), isReversed: next(2) === 1 };
  },
  keep: ({ samples, across, down, isReversed, ...size }) => {
    const picture: Samples = { ...size, data: Uint8Array.from(samples) };
    const [columns, rows] = [Math.ceil(size.width / across), Math.ceil(size.height / down)];
    const from = rows >> 1;
    // In two goes, as with a large one.
    const made = [...average(picture, across, down, isReversed, 0, from), ...average(picture, across, down, isReversed, from, rows)];
    expect(made).toHaveLength(columns * rows * 4);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const dots: number[][] = [];
        for (let y = row * down; y < Math.min(size.height, (row + 1) * down); y++) {
          for (let x = column * across; x < Math.min(size.width, (column + 1) * across); x++) dots.push(dotOf(picture, isReversed, x, y));
        }
        const there = dots.reduce((sum, dot) => sum + dot[3]!, 0);
        const meant = [0, 1, 2].map((part) => (there === 0 ? 0 : dots.reduce((sum, dot) => sum + dot[part]! * dot[3]!, 0) / there));
        const at = (row * columns + column) * 4;
        for (const [part, value] of [...meant, there / dots.length].entries()) expect(Math.abs(made[at + part]! - value)).toBeLessThan(0.51);
      }
    }
  },
});

/** A browser in which a canvas has so many dots at most, in all and on a side. Tells what comes of pictures that are larger. */
function browser(most: number, side = 32_767) {
  const made: { width: number; height: number; rows: [top: number, rows: number][] }[] = [];
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number) {}
  });
  vi.stubGlobal('OffscreenCanvas', class {
    rows: [number, number][] = [];
    constructor(readonly width: number, readonly height: number) {
      made.push(this);
    }
    getContext() {
      return { putImageData: ({ data, width }: ImageData, _: number, top: number) => void this.rows.push([top, data.length / width / 4]) };
    }
    transferToImageBitmap() {
      return 'a small one';
    }
  });
  const resizer = {
    MAX_DIM: side,
    needsToBeResized: (width: number, height: number) => width > side || height > side || width * height > most,
    createImage: async () => {
      throw new Error('pdf.js does it');
    },
  };
  const pictures = { createMask: async () => 'by pdf.js' as unknown };
  makeSmaller(resizer, pictures, average);
  const blank = (width: number, height: number, kind: number) => ({ width, height, kind, data: new Uint8Array(0), interpolate: true });
  return { made, resizer: resizer as unknown as Parameters<typeof makeSmaller>[0], pictures, blank };
}

afterEach(() => void vi.unstubAllGlobals());

test.each([
  ['one that is only too long stays as wide as it is', 60, 200_000, 2 ** 28, [60, 28_572]],
  ['and the other way round', 40_001, 7, 2 ** 28, [20_001, 7]],
  ['one of too many dots gets smaller both ways', 9000, 9000, 2 ** 26, [4500, 4500]],
  ['a browser can have room for few', 6000, 4000, 2 ** 22, [2000, 1334]],
])('a picture that is too large for a canvas fits: %s', async (_, width, height, most, size) => {
  const { made, resizer, blank } = browser(most);
  const small = await resizer.createImage(blank(width, height, BITS));
  expect(small).toEqual({ width: size[0], height: size[1], kind: BITS, data: null, bitmap: 'a small one', interpolate: true });
  expect(made.map((canvas) => [canvas.width, canvas.height])).toEqual([size]);
  // Each row once, and not too many at a time.
  const { rows } = made[0]!;
  expect(rows.map(([top]) => top)).toEqual(rows.map((_, index) => index * 256));
  expect(rows.reduce((sum, [, count]) => sum + count, 0)).toBe(size[1]);
});

test('a damaged file can say any size, and that is no endless work', async () => {
  const { resizer, blank } = browser(2 ** 28);
  for (const kind of [STENCIL, BITS, RGB, RGBA]) {
    expect(await resizer.createImage({ ...blank(1_000_000, 1_000_000, kind), data: new Uint8Array(300_000) })).toMatchObject({ width: 8929, height: 8929 });
  }
});

test('a stencil takes no four bytes for each of its bits', async () => {
  const { resizer, pictures } = browser(2 ** 28);
  const entries: Record<string, unknown> = { Width: 24_000, Height: 24_000, Decode: [1, 0] };
  const asked: number[] = [];
  const image = {
    dict: { get: (_: string, name: string) => entries[name], getArray: (_: string, name: string) => entries[name] },
    getImageData: async (length: number) => {
      asked.push(length);
      return new Uint8Array(0);
    },
  };
  const createImage = vi.spyOn(resizer, 'createImage').mockImplementation(async (picture) => picture);
  await pictures.createMask.call(pictures, ...([{ image, isOffscreenCanvasSupported: true }] as unknown as []));
  expect(asked).toEqual([72_000_000]);
  expect(createImage.mock.calls.map(([{ width, height, kind }, isReversed]) => [width, height, kind, isReversed])).toEqual([[24_000, 24_000, STENCIL, true]]);
  // A file can also say that it says nothing of them.
  entries.Decode = null;
  await pictures.createMask.call(pictures, ...([{ image, isOffscreenCanvasSupported: true }] as unknown as []));
  expect(createImage.mock.lastCall?.[1]).toBe(false);
  // All others are left to pdf.js.
  expect(await pictures.createMask.call(pictures, ...([{ image, isOffscreenCanvasSupported: false }] as unknown as []))).toBe('by pdf.js');
  entries.Height = 100;
  expect(await pictures.createMask.call(pictures, ...([{ image, isOffscreenCanvasSupported: true }] as unknown as []))).toBe('by pdf.js');
});
