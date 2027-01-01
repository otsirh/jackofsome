import { lightPng, type OutputType, type Size } from '@jackofsome/image';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pageIn } from '../../../packages/image/test/page.ts';
import { convert } from '../src/convert.ts';

vi.mock('@jackofsome/image', async (original) => ({ ...(await original<object>()), lightPng: vi.fn() }));

const FULL: Size = { width: 2000, height: 1500 };
const { signal } = new AbortController();

beforeEach(() => {
  pageIn((drawn) => drawn);
  vi.stubGlobal('createImageBitmap', async () => ({ ...FULL, close() {} }));
  // Two bytes for each pixel. Of what is too heavy there is only the size, and that is a little too much.
  vi.mocked(lightPng).mockReset().mockImplementation(async ({ width, height }: HTMLCanvasElement, _signal?: AbortSignal, most = Infinity) => {
    const size = width * height * 2;
    return (size > most ? { size: size * 1.03 } : new Blob([new Uint8Array(size)], { type: 'image/png' })) as Blob;
  });
});
afterEach(() => void vi.unstubAllGlobals());

const save = async (type: OutputType, maxBytes: number | null) => (await convert(new File(['a photo'], 'photo.bmp'), { type, maxBytes, maxSide: null }, false, signal)).result!;
const packed = () => vi.mocked(lightPng).mock.calls as unknown as [canvas: HTMLCanvasElement, signal: AbortSignal, most: number][];

test('a PNG is a light one, and no other format goes that way', async () => {
  expect((await save('image/png', null)).blob.size).toBe(6_000_000);
  expect(packed().map(([, by, most]) => [by, most])).toEqual([[signal, Infinity]]);
  expect(await (await save('image/webp', null)).blob.text()).toBe('picture');
  expect(packed()).toHaveLength(1);
});

test('under a limit only the PNG that fits is packed to the end', async () => {
  const { blob, size } = await save('image/png', 1_000_000);
  expect(blob).toBeInstanceOf(Blob);
  expect(blob.size).toBe(size.width * size.height * 2);
  expect(blob.size).toBeLessThanOrEqual(1_000_000);
  expect(blob.size).toBeGreaterThan(850_000);
  // The first one told how much smaller it has to be.
  expect(packed().map(([, by, most]) => [by, most])).toEqual(Array(2).fill([signal, 1_000_000]));
});
