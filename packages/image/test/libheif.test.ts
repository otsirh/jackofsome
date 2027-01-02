import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeEach, expect, test, vi } from 'vitest';
import { heic } from '../../e2e/src/samples/pictures.ts';
import type { Reply } from '../src/heic.worker.ts';

// The worker of the decoder with libheif itself in it, and a browser around it that only keeps what it is given.

const wasm = readFileSync(createRequire(import.meta.url).resolve('libheif-js/libheif-wasm/libheif.wasm'));
let libheif: { HEAPU8: Uint8Array };
vi.mock('libheif-js/libheif-wasm/libheif.js', async (original) => {
  const { default: start } = await original<{ default: (options: object) => typeof libheif }>();
  return { default: (options: object) => (libheif = start(options)) };
});

interface Picture { width: number; height: number; pixels: Uint8ClampedArray }
let read: (bytes: Uint8Array) => Promise<Picture | string>;

beforeEach(async () => {
  const answers = new Map<number, (reply: Reply) => void>();
  const worker = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: (reply: Reply | null) => reply && answers.get(reply.id)!(reply) };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('ImageData', class { constructor(readonly pixels: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
  vi.stubGlobal('createImageBitmap', async (picture: Picture) => picture);
  vi.spyOn(console, 'log').mockReturnValue();
  vi.resetModules();
  await import('../src/heic.worker.ts');
  worker.onmessage!({ data: Uint8Array.from(wasm).buffer });
  read = (bytes) => new Promise((resolve) => {
    const id = answers.size;
    answers.set(id, (reply) => resolve('error' in reply ? reply.error : reply.bitmap as unknown as Picture));
    worker.onmessage!({ data: { id, bytes: Uint8Array.from(bytes).buffer } });
  });
  return () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  };
});

const photo = (width: number, height: number) => heic('photo.heic', width, height, (x, y) => (x < 32 ? '#c03030' : y < 32 ? '#30a050' : '#3050c0')).bytes;

test('every pixel of a photo has its place, also where libheif leaves room at the end of each row', async () => {
  for (const width of [318, 320]) {
    const { width: across, height, pixels } = (await read(photo(width, 240))) as Picture;
    expect([across, height, pixels.length]).toEqual([width, 240, width * 240 * 4]);
    const at = (x: number, y: number) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    for (const [[x, y], color] of [[[2, 200], [0xc0, 0x30, 0x30]], [[width - 2, 2], [0x30, 0xa0, 0x50]], [[width - 2, 238], [0x30, 0x50, 0xc0]]] as const) {
      for (const [index, value] of color.entries()) expect(Math.abs(at(x, y)[index]! - value), `${x}, ${y}`).toBeLessThan(6);
    }
  }
});

test('a photo in which a single byte is wrong is answered for, and the next one is read', async () => {
  // As wide as this, its rows have room left at their ends, and libheif's own JavaScript layer fails at them without a word.
  const whole = photo(62, 64);
  const answer = (bytes: Uint8Array) => Promise.race([read(bytes), new Promise((resolve) => setTimeout(() => resolve('no answer'), 2000))]);
  // The name of the part that says how large the picture is.
  const size = Buffer.from(whole).indexOf('ispe');
  expect(await answer(whole.with(size, 0))).toBe('libheif could not tell the size of the image');
  expect(await answer(whole)).toMatchObject({ width: 62, height: 64 });
  // Every third byte of what comes before the picture, turned around.
  for (let at = 0; at < whole.length - 64 * 64 * 1.5; at += 3) expect(await answer(whole.with(at, whole[at]! ^ 0xff)), `Byte ${at}`).not.toBe('no answer');
});

test('the decoder keeps nothing of the photos that it has read', async () => {
  const large = photo(1200, 800);
  for (let count = 0; count < 3; count++) await read(large);
  const before = libheif.HEAPU8.length;
  for (let count = 0; count < 20; count++) await read(large);
  expect(libheif.HEAPU8.length).toBe(before);
});
