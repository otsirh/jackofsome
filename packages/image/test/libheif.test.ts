import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { heic, type HeicOptions, type Paint } from '../../e2e/src/samples/pictures.ts';
import type { Reply } from '../src/heic.worker.ts';

// The worker of the decoder with libheif itself in it, and a browser around it that only keeps what it is given.

const wasm = readFileSync(createRequire(import.meta.url).resolve('libheif-js/libheif-wasm/libheif.wasm'));
/** What these tests ask of libheif itself. */
interface Libheif {
  HEAPU8: Uint8Array;
  HeifDecoder: new () => { decode(bytes: Uint8Array): { handle: unknown }[] };
  heif_colorspace: { heif_colorspace_RGB: unknown };
  heif_chroma: { heif_chroma_interleaved_RGBA: unknown };
  heif_js_decode_image2(handle: unknown, colors: unknown, order: unknown): { channels: { data: Uint8Array; stride: number; width: number; height: number }[] };
}
let libheif: Libheif;
vi.mock('libheif-js/libheif-wasm/libheif.js', async (original) => {
  const { default: start } = await original<{ default: (options: object) => typeof libheif }>();
  return { default: (options: object) => (libheif = start(options)) };
});

interface Picture { width: number; height: number; data: Uint8ClampedArray; colorSpace?: string }
let read: (bytes: Uint8Array) => Promise<Picture | string>;

beforeEach(async () => {
  const answers = new Map<number, (reply: Reply) => void>();
  const worker = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: (reply: Reply | null) => reply && answers.get(reply.id)!(reply) };
  vi.stubGlobal('self', worker);
  // As in Firefox, which does not ask for a color space.
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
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

/** One that asks, as all others do. */
const knowP3 = () => vi.stubGlobal('ImageData', class {
  readonly colorSpace: string;
  constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number, { colorSpace }: ImageDataSettings) {
    this.colorSpace = colorSpace!;
  }
});

const photo = (width: number, height: number) => heic('photo.heic', width, height, (x, y) => (x < 32 ? '#c03030' : y < 32 ? '#30a050' : '#3050c0')).bytes;

test('every pixel of a photo has its place, also where libheif leaves room at the end of each row', async () => {
  for (const width of [318, 320]) {
    const { width: across, height, data } = (await read(photo(width, 240))) as Picture;
    expect([across, height, data.length]).toEqual([width, 240, width * 240 * 4]);
    const at = (x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
    for (const [[x, y], color] of [[[2, 200], [0xc0, 0x30, 0x30]], [[width - 2, 2], [0x30, 0xa0, 0x50]], [[width - 2, 238], [0x30, 0x50, 0xc0]]] as const) {
      for (const [index, value] of color.entries()) expect(Math.abs(at(x, y)[index]! - value), `${x}, ${y}`).toBeLessThan(6);
    }
  }
});

describe('a photo in Display P3, as every iPhone takes them', () => {
  const file = heic('photo.heic', 64, 48, '#f0961e', { displayP3: true }).bytes;
  const middle = ({ data }: Picture) => [...data.subarray(64 * 24 * 4, 64 * 24 * 4 + 4)];
  const expectColor = (picture: Picture, color: number[]) => color.forEach((value, index) => expect(Math.abs(middle(picture)[index]! - value), `${middle(picture)}`).toBeLessThan(6));

  test('a browser that knows these colors is told so', async () => {
    knowP3();
    const picture = (await read(file)) as Picture;
    expect(picture.colorSpace).toBe('display-p3');
    expectColor(picture, [240, 150, 30, 255]);
  });

  test('one that does not gets the same colors in sRGB', async () => expectColor((await read(file)) as Picture, [255, 145, 0, 255]));

  test('what is in sRGB stays as it is', async () => {
    expectColor((await read(heic('photo.heic', 64, 48, '#f0961e').bytes)) as Picture, [240, 150, 30, 255]);
  });
});

const COLORS = ['#e61e1e', '#1ec828', '#1e32dc', '#f0961e', '#808080', '#c87864', '#5aa03c', '#fafafa'];
/** What those of Display P3 are in sRGB, as all browsers draw them. */
const IN_SRGB = ['#fb0000', '#00cc00', '#1733e5', '#ff9100', '#808080', '#d5735f', '#3da227', '#fafafa'];
const paint: Paint = (x, y) => COLORS[(y < 32 ? 0 : 4) + (x >> 5)]!;
const numbers = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
/** The same eight colors in a file of any kind, each in a field of its own, and what is read in the middle of each. */
async function fields(options: HeicOptions): Promise<number[][]> {
  const { data } = (await read(heic('photo.heic', 128, 64, paint, options).bytes)) as Picture;
  return COLORS.map((_, index) => {
    const at = ((index < 4 ? 16 : 48) * 128 + (index % 4) * 32 + 16) * 4;
    return [...data.subarray(at, at + 3)];
  });
}
function expectColors(found: number[][], meant: number[][], within = 6) {
  const apart = found.map((color, index) => Math.max(...color.map((value, channel) => Math.abs(value - meant[index]![channel]!))));
  expect(Math.max(...apart), `${found.join(' · ')} and not ${meant.join(' · ')}`).toBeLessThanOrEqual(within);
}

describe.each(['pq', 'hlg'] as const)('a photo for HDR, as cameras take them (%s)', (hdr) => {
  test('has the colors that it has in any other file', async () => {
    expectColors(await fields({ hdr }), COLORS.map(numbers));
    // The same in Display P3 reach beyond what there is in sRGB, and come as near to it as they can.
    expectColors(await fields({ hdr, displayP3: true }), IN_SRGB.map(numbers));
    knowP3();
    expectColors(await fields({ hdr, displayP3: true }), COLORS.map(numbers));
  });

  /** From black to 1000 cd/m², which is 4.926 times as bright as paper, in one row. */
  const ramp = async (light: (share: number) => number) => {
    const { data } = (await read(heic('ramp.heic', 1024, 16, '#ffffff', { hdr, times: (x) => light(x / 1023) }).bytes)) as Picture;
    return Array.from({ length: 1024 }, (_, x) => data[x * 4]!);
  };

  test('never gets darker where there is more light, and has no steps in a clear sky', async () => {
    const steps = await ramp((share) => 4.926 * share ** 2.4);
    expect([steps[0], steps.at(-1)]).toEqual([0, 255]);
    const rises = steps.slice(1).map((step, index) => step - steps[index]!);
    expect(Math.min(...rises)).toBe(0);
    expect(Math.max(...rises)).toBeLessThanOrEqual(2);
  });

  test('keeps paper white, and what is brighter is brighter still', async () => {
    const LIGHTS = [0.75, 1, 1.5, 2.2, 3.3, 4.9];
    const steps = await ramp((share) => LIGHTS[Math.floor(share * 5.99)]!);
    const [dim, ...bright] = LIGHTS.map((_, index) => steps[Math.round(((index + 0.5) * 1023) / 5.99)]!);
    // So much light is not changed yet.
    expect(Math.abs(dim! - 225)).toBeLessThanOrEqual(1);
    expect(bright[0]).toBeGreaterThan(235);
    bright.slice(1).forEach((step, index) => expect(step - bright[index]!, `${bright}`).toBeGreaterThanOrEqual(3));
  });
});

test('a photo for HDR may have only eight bits, and places where nothing is', async () => {
  // So much is paper in PQ: 203 cd/m².
  const paper = (await read(heic('photo.heic', 64, 48, '#949494', { says: [[9, 16, 6]] }).bytes)) as Picture;
  expect([...paper.data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
  const cutOut = (await read(heic('photo.heic', 64, 48, (x) => (x < 32 ? '#00000000' : '#80808080'), { hdr: 'pq' }).bytes)) as Picture;
  expect([cutOut.data[3], ...cutOut.data.subarray(48 * 4, 48 * 4 + 4)]).toEqual([0, 128, 128, 128, 128]);
});

test('the far colors of BT.2020 are brought near, also without HDR', async () => {
  // As macOS 27.3 shows the same file.
  const near = [[255, 0, 0], [0, 211, 0], [0, 47, 229], [255, 134, 0], [128, 128, 128], [236, 104, 96], [0, 167, 33], [250, 250, 250]];
  const nearInP3 = [[255, 0, 33], [0, 206, 27], [0, 45, 220], [255, 142, 25], [128, 128, 128], [220, 112, 101], [53, 164, 57], [250, 250, 250]];
  expectColors(await fields({ says: [[9, 13, 6]] }), near);
  knowP3();
  expectColors(await fields({ says: [[9, 13, 6]] }), nearInP3);
  // By the curve of television, the middle is a little brighter.
  expect((await fields({ says: [[9, 14, 6]] }))[4]).toEqual([140, 140, 140]);
});

test('what is not for HDR comes out as libheif has it, to the last dot', async () => {
  knowP3();
  const P3 = 'display-p3';
  const files: HeicOptions[] = [
    {}, { displayP3: true }, { layer: true }, { displayP3: true, gainMap: 'apple' }, { displayP3: true, gainMap: 'standard' }, { gainMap: 'standard' },
    { says: [[1, 13, 6]] }, { says: [[12, 1, 6]] }, { says: [[2, 2, 6]] }, { says: [[9, 2, 6]] }, { says: [[9, 16, 6], P3] }, { says: [P3, [9, 18, 6]] },
    // Ten bits and two for each color, as in a photo for HDR, but it says that it is none.
    { hdr: 'pq', says: [[1, 13, 9]] }, { hdr: 'hlg', says: [P3] },
  ];
  for (const options of files) {
    const { bytes } = heic('photo.heic', 126, 62, paint, options);
    const { data } = (await read(bytes)) as Picture;
    const [image] = new libheif.HeifDecoder().decode(bytes);
    const [itself] = libheif.heif_js_decode_image2(image!.handle, libheif.heif_colorspace.heif_colorspace_RGB, libheif.heif_chroma.heif_chroma_interleaved_RGBA).channels;
    const rows = Array.from({ length: 62 }, (_, y) => itself!.data.subarray(y * itself!.stride, y * itself!.stride + 126 * 4));
    expect(Buffer.concat(rows).equals(Buffer.from(data)), JSON.stringify(options)).toBe(true);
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
