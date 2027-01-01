import { deflateSync, inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { lightPng as LightPng } from '../src/lightPng.ts';
import type { packPng as PackPng } from '../src/packPng.ts';
import type { Size } from '../src/scale.ts';
import { dice, join, pngChunk } from './files.ts';
import { pageIn, type Answer } from './page.ts';
import { WorkerInNode } from './worker.ts';

type Color = [red: number, green: number, blue: number, solid: number];
type Paint = (x: number, y: number, size: Size) => Color;

const [WHITE, BLACK, NOTHING]: [Color, Color, Color] = [[255, 255, 255, 255], [0, 0, 0, 255], [0, 0, 0, 0]];
const next = dice();
const grain = Uint8Array.from({ length: 65_536 }, () => next(256));
const noise = (x: number, y: number) => grain[(x * 7 + y * 331) & 0xffff]!;
/** As from a camera: hardly two pixels are the same, and each is near to the ones around it. */
const photo: Paint = (x, y) => {
  const light = 128 + 90 * Math.sin(x / 130) * Math.cos(y / 110);
  return [light + (noise(x, y) >> 5), light / 2 + 60 + (noise(y, x) >> 5), 255 - light + (noise(x + 9, y) >> 6), 255];
};
const letters: Paint = (x, y) => (x % 9 < 6 && y % 15 < 9 && grain[(x % 9) + (y % 15) * 9 + (noise(Math.floor(x / 9), Math.floor(y / 15)) % 26) * 90]! < 90 ? BLACK : WHITE);
const isLast = (x: number, y: number, { width, height }: Size) => x === width - 1 && y === height - 1;

/** The pixels of a picture, one after another, as a canvas hands them over. */
function draw(size: Size, paint: Paint): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(size.width * size.height * 4);
  for (let at = 0; at < pixels.length; at += 4) pixels.set(paint((at / 4) % size.width, Math.floor(at / 4 / size.width), size), at);
  return pixels;
}
/** Whether another program finds these pixels in the file. Not by `toEqual`, which takes seconds to compare a million of them. */
async function shows(file: Blob, { width, height }: Size, pixels: Uint8ClampedArray<ArrayBuffer>): Promise<boolean> {
  const { data, info } = await sharp(await file.arrayBuffer()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return info.width === width && info.height === height && data.equals(new Uint8Array(pixels.buffer));
}
/** The chunks of a PNG. Joined anew with their lengths and check sums, they have to be the file. */
async function chunksOf(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const chunks: { type: string; content: Uint8Array }[] = [];
  for (let at = 8; at < bytes.length; at += 12 + chunks.at(-1)!.content.length) {
    chunks.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), content: bytes.subarray(at + 8, at + 8 + view.getUint32(at)) });
  }
  expect(join([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], ...chunks.map(({ type, content }) => pngChunk(type, content)))).toEqual(bytes);
  return chunks;
}
const contentOf = async (file: Blob, type: string) => (await chunksOf(file)).find((chunk) => chunk.type === type)!.content;
/** How many bits each number has, and of which kind the picture is. */
const storedAs = async (file: Blob) => [...(await contentOf(file, 'IHDR')).subarray(8, 10)];

let workers: WorkerInNode[];
let packPng: typeof PackPng;
let lightPng: typeof LightPng;

beforeEach(async () => {
  workers = [];
  vi.stubGlobal('Worker', class extends WorkerInNode {
    constructor(script: Blob) {
      super(script);
      workers.push(this);
    }
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((script) => script as unknown as string);
  // The page keeps its worker.
  vi.resetModules();
  ({ packPng } = await import('../src/packPng.ts'));
  ({ lightPng } = await import('../src/lightPng.ts'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Gives the rows of these pixels, and keeps the numbers of those that were asked for. */
function reader(pixels: Uint8ClampedArray, { width }: Size) {
  return vi.fn((top: number, rows: number) => new Uint8ClampedArray(pixels.subarray(top * width * 4, (top + rows) * width * 4)));
}
const pack = async (size: Size, paint: Paint, most = Infinity) => (await packPng(size, reader(draw(size, paint), size), most))!;
const packed = async (size: Size, paint: Paint) => (await pack(size, paint)) as Blob;

/** More pixels than come at a time, so that the last rows come by themselves. */
const LARGE = { width: 1100, height: 1000 };

describe('a picture comes out as it was, in no more bits than it needs', () => {
  const seen = ([red, green, blue]: Color, solid: number): Color => [red, green, blue, Math.min(255, solid)];
  const gray = (light: number, solid: number) => seen([light % 256, light % 256, light % 256, 0], solid);
  const shades: Color[] = [NOTHING, [200, 30, 30, 1], [200, 30, 30, 128], [30, 30, 30, 254], WHITE, BLACK];
  /** So many colors, next to each other in any order. */
  const colors = (count: number): Paint => (x, y) => [((noise(x, y) % count) * 5) & 255, noise(x, y) % count, 77, 255];
  test.each<[name: string, stored: [bits: number, kind: number], paint: Paint]>([
    ['one color', [1, 3], () => [250, 248, 240, 255]],
    ['nothing at all', [1, 3], () => NOTHING],
    ['two colors', [1, 3], letters],
    ['three colors', [2, 3], colors(3)],
    ['four colors', [2, 3], colors(4)],
    ['five colors', [4, 3], colors(5)],
    ['sixteen colors', [4, 3], colors(16)],
    ['seventeen colors', [8, 3], colors(17)],
    ['as many colors as a list has room for', [8, 3], colors(256)],
    ['one color more than that, at the very end', [8, 2], (x, y, size) => (isLast(x, y, size) ? [1, 2, 3, 255] : colors(256)(x, y, size))],
    ['a few colors, and some of them see-through', [4, 3], (x, y) => shades[noise(x, y) % 6]!],
    ['a photo', [8, 2], photo],
    ['a photo in gray', [8, 3], (x, y, size) => gray(photo(x, y, size)[0], 255)],
    ['a photo with soft edges', [8, 6], (x, y, size) => seen(photo(x, y, size), 1 + x)],
    ['a photo that is see-through only at the very end', [8, 6], (x, y, size) => seen(photo(x, y, size), isLast(x, y, size) ? 254 : 255)],
    ['gray shadows', [8, 4], (x, y) => gray(y, 1 + x)],
    ['gray shadows with one pixel in color at the very end', [8, 6], (x, y, size) => (isLast(x, y, size) ? [9, 9, 10, 255] : gray(y, 1 + x))],
  ])('%s', async (_, stored, paint) => {
    // Thirteen pixels of one, two or four bits do not fill their last byte.
    for (const size of [LARGE, { width: 13, height: 9 }, { width: 1, height: 40 }, { width: 40, height: 1 }, { width: 1, height: 1 }]) {
      const pixels = draw(size, paint);
      const file = (await packPng(size, reader(pixels, size), Infinity)) as Blob;
      expect(file.type).toBe('image/png');
      expect(await shows(file, size, pixels), `${size.width} × ${size.height}`).toBe(true);
      if (size === LARGE) expect(await storedAs(file)).toEqual(stored);
    }
  });
});

test('nothing is in the file but what the picture needs, and that its colors are sRGB', async () => {
  const types = async (paint: Paint) => (await chunksOf(await packed({ width: 300, height: 200 }, paint))).map(({ type }) => type);
  expect(await types(photo)).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND']);
  expect(await types(letters)).toEqual(['IHDR', 'sRGB', 'PLTE', 'IDAT', 'IEND']);

  const colors: Color[] = [WHITE, [9, 8, 7, 100], BLACK, NOTHING];
  const file = await packed({ width: 4, height: 1 }, (x) => colors[x]!);
  expect((await chunksOf(file)).map(({ type }) => type)).toEqual(['IHDR', 'sRGB', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  expect([...(await contentOf(file, 'sRGB'))]).toEqual([0]);
  // What can be seen through comes first, and how solid it is stands for those colors alone.
  expect([...(await contentOf(file, 'PLTE'))]).toEqual([0, 0, 0, 9, 8, 7, 0, 0, 0, 255, 255, 255]);
  expect([...(await contentOf(file, 'tRNS'))]).toEqual([0, 100]);
  expect((await sharp(await file.arrayBuffer()).metadata()).space).toBe('srgb');
});

test('rows are stored in whichever way is lighter: letters as they are, and a photo by what is around each pixel', async () => {
  const size = { width: 900, height: 600 };
  /** The ways in which the rows are stored, and how heavy they would be as they are. */
  const look = async (paint: Paint, bytesInRow: number) => {
    const file = await packed(size, paint);
    const rows = inflateSync(await contentOf(file, 'IDAT'));
    expect(rows.length).toBe(size.height * (1 + bytesInRow));
    return { file, ways: new Set(Array.from({ length: size.height }, (_, y) => rows[y * (1 + bytesInRow)])) };
  };
  expect((await look(letters, 113)).ways).toEqual(new Set([0]));

  const { file, ways } = await look(photo, 2700);
  expect(ways).not.toContain(0);
  const asItIs = draw(size, photo).filter((_, at) => at % 4 < 3);
  expect(file.size).toBeLessThan(0.7 * deflateSync(asItIs).length);
  // Evenly from one color to another, every row has the same small steps.
  expect((await packed(size, (x, y) => [x % 256, y % 256, (x + y) % 256, 255])).size).toBeLessThan(12_000);
});

test('the rows come some at a time, and never while others are still there', async () => {
  const size = { width: 1700, height: 1400 };
  const pixels = draw(size, photo);
  const read = reader(pixels, size);
  await packPng(size, read, Infinity);
  const [tops, rows] = [0, 1].map((at) => read.mock.calls.map((call) => call[at]!));
  // First to see what the picture is made of, and then to pack it.
  expect(tops).toEqual([0, 617, 1234, 0, 617, 1234]);
  expect(rows).toEqual([617, 617, 166, 617, 617, 166]);
});

describe('what would take more bytes than it may', () => {
  const size = { width: 1700, height: 1800 };
  /** A photo at the top of a white page. */
  const page: Paint = (x, y, size) => (y < 1000 ? photo(x, y, size) : WHITE);

  test.each<[string, Paint]>([['a photo', photo], ['a page that is only partly a photo', page]])('%s is left unfinished, and how heavy it is can be told all the same', async (_, paint) => {
    const whole = await packed(size, paint);
    const about = await pack(size, paint, 1_200_000);
    expect(whole.size).toBeGreaterThan(1_500_000);
    expect(about).not.toBeInstanceOf(Blob);
    expect(about.size / whole.size).toBeGreaterThan(0.97);
    expect(about.size / whole.size).toBeLessThan(1.05);
  });

  test('is finished if it may take just as many', async () => {
    const { size: most } = await pack(size, page);
    expect(await pack(size, page, most)).toBeInstanceOf(Blob);
  });

  test.each<[string, Paint, height: number, most: number]>([
    ['that shows only when all of its rows are there', photo, 600, 1_100_000],
    ['all of it is packed soon', letters, 1400, 1000],
  ])('is finished if %s', async (_, paint, height, most) => {
    const size = { width: 1700, height };
    const file = (await pack(size, paint, most)) as Blob;
    expect(file.size).toBeGreaterThan(most);
    expect(await shows(file, size, draw(size, paint))).toBe(true);
  });
});

test('the memory of each part is given back before the next one comes, for a browser may be slow to take it back by itself', async () => {
  const size = { width: 1700, height: 1400 };
  const giveBack = vi.spyOn(ArrayBuffer.prototype as unknown as { transfer: (size: number) => ArrayBuffer }, 'transfer');
  const read = reader(draw(size, photo), size);
  await packPng(size, (top, rows) => {
    expect(giveBack).toHaveBeenCalledTimes(read.mock.calls.length);
    return read(top, rows);
  }, Infinity);
  expect(read).toHaveBeenCalledTimes(6);
  expect(giveBack.mock.calls).toEqual(Array(5).fill([0]));
});

test('pictures that are packed at the same time do not get mixed up, and one worker packs them all', async () => {
  const paints = Array.from({ length: 6 }, (_, index): Paint => (x, y) => [index, x % 256, (x * y * index) & 255, 255]);
  const size = { width: 120, height: 90 };
  const files = await Promise.all(paints.map((paint) => packed(size, paint)));
  for (const [index, file] of files.entries()) expect(await shows(file, size, draw(size, paints[index]!))).toBe(true);
  expect(workers).toHaveLength(1);
});

test('a picture that is given up is not read any further, and the worker does not wait for the rest of it', async () => {
  const told = vi.spyOn(WorkerInNode.prototype, 'postMessage');
  const stop = new AbortController();
  const read = reader(draw(LARGE, photo), LARGE).mockImplementationOnce(() => {
    stop.abort(new Error('Other settings'));
    return draw(LARGE, photo);
  });
  await expect(packPng(LARGE, read, Infinity, stop.signal)).rejects.toThrow('Other settings');
  expect(read).toHaveBeenCalledTimes(1);
  expect(Object.keys(told.mock.lastCall![0] as object)).toEqual(['id']);
  expect(await packed({ width: 5, height: 5 }, letters)).toBeInstanceOf(Blob);
});

test('without its pixels a picture is not packed, and the next one is', async () => {
  const read = reader(draw(LARGE, photo), LARGE);
  read.mockImplementationOnce(() => {
    throw new Error('No room');
  });
  expect(await packPng(LARGE, read, Infinity)).toBeNull();
  // A color that was not there the first time has no place in the list.
  const changed = reader(draw(LARGE, letters), LARGE);
  changed.mockImplementationOnce((_, rows) => new Uint8ClampedArray(rows * LARGE.width * 4).fill(255));
  expect(await packPng({ ...LARGE, height: 900 }, changed, Infinity)).toBeNull();
  expect(await packPng(LARGE, read, Infinity)).toBeInstanceOf(Blob);
});

test('if the worker breaks, the picture that it was at is not packed, nor are those after it', async () => {
  const read = reader(draw(LARGE, photo), LARGE).mockImplementationOnce(() => {
    setImmediate(() => workers[0]!.onerror!(new Event('error')));
    return draw(LARGE, photo);
  });
  expect(await packPng(LARGE, read, Infinity)).toBeNull();
  expect(workers[0]!.isEnded).toBe(true);
  expect(await packPng(LARGE, read, Infinity)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});

describe('of a canvas', () => {
  /** One with this picture on it, in a browser that hands it over like this, and what the page has asked its canvases for. */
  function canvasWith(paint: Paint, answer: Answer = (drawn) => drawn) {
    const { canvas, context, asked } = pageIn(answer);
    context.drawImage({ ...LARGE, data: draw(LARGE, paint) } as unknown as CanvasImageSource, 0, 0);
    return { canvas: Object.assign(canvas, LARGE) as HTMLCanvasElement & { pictures: unknown[] }, context, asked };
  }

  test('the file has the pixels that are on it, and it is not the browser that writes it', async () => {
    const { canvas, asked } = canvasWith(photo);
    expect(await shows((await lightPng(canvas))!, LARGE, draw(LARGE, photo))).toBe(true);
    expect(asked).not.toContain('toBlob');
  });

  test('one that is emptied meanwhile, as when the graphics card breaks down, is not saved half empty', async () => {
    const { canvas, context } = canvasWith(photo);
    const read = context.getImageData.bind(context);
    let times = 0;
    context.getImageData = (...area: Parameters<typeof read>) => {
      // Once to see that there is something, twice to see what it is made of, and twice to pack it. The last time there is nothing left.
      if (++times === 5) canvas.pictures.length = 0;
      return read(...area);
    };
    expect(await lightPng(canvas)).toBeNull();
    expect(times).toBeGreaterThan(5);
  });

  test('one with nothing on it is saved all the same', async () => {
    expect(await shows((await lightPng(canvasWith(() => NOTHING).canvas))!, LARGE, draw(LARGE, () => NOTHING))).toBe(true);
  });

  test.each<[string, (canvas: HTMLCanvasElement) => void]>([
    ['there is no worker that packs it', () => vi.stubGlobal('Worker', undefined)],
    ['its colors are not sRGB, which the file would say', (canvas) => Object.assign(canvas, { getContextAttributes: () => ({ colorSpace: 'display-p3' }) })],
    ['the canvas has no transparency', (canvas) => Object.assign(canvas, { getContextAttributes: () => ({ alpha: false }) })],
  ])('the browser writes the file if %s', async (_, change) => {
    const { canvas } = canvasWith(photo);
    change(canvas);
    expect(await (await lightPng(canvas))!.text()).toBe('picture');
  });

  test('if the browser hands over other pixels than the ones drawn, there is no file', async () => {
    const { ReadBackError } = await import('../src/readback.ts');
    const { canvas, asked } = canvasWith(photo, () => 255);
    await expect(lightPng(canvas)).rejects.toThrow(ReadBackError);
    expect(asked).not.toContain('toBlob');
  });
});
