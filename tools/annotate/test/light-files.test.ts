import { lightPng } from '@jackofsome/image';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { renderImage } from '../src/draw.ts';
import { open, pageWithRoomFor } from './page.ts';

vi.mock('@jackofsome/image', async (original) => ({ ...(await original<object>()), lightPng: vi.fn() }));

const WHOLE = { x: 0, y: 0, width: 60, height: 40 };
const light = new Blob(['light'], { type: 'image/png' });

beforeEach(() => void vi.mocked(lightPng).mockReset().mockResolvedValue(light));
afterEach(() => void vi.unstubAllGlobals());

/** The picture as it is finished in a browser that makes files of so many bytes of it. */
async function finish(type: Parameters<typeof renderImage>[3], solid = 255, weights = { 'image/png': 2000, 'image/jpeg': 1000 }): Promise<Blob> {
  pageWithRoomFor(Infinity).weights = weights;
  const { renderImage } = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
  return (await renderImage({ ...WHOLE, at: () => [200, 120, 80, solid] } as unknown as ImageBitmap, [], WHOLE, type, 500)).blob;
}

test('what is saved as a PNG is a light one', async () => {
  // The file has said that it has lost nothing, or the weight that it is no photo, or something can be seen through.
  for (const made of [finish('image/png'), finish(null), finish('image/jpeg', 130)]) expect(await made).toBe(light);
});

test('what is copied is made by the browser, which is sooner', async () => {
  const copy = await finish('clipboard');
  expect(copy.type).toBe('image/png');
  expect(open(copy).at(30, 20)).toEqual([200, 120, 80, 255]);
  // Nor does a copy become a JPEG, however heavy it is.
  expect((await finish('clipboard', 255, { 'image/png': 90_000, 'image/jpeg': 1000 })).type).toBe('image/png');
  expect(lightPng).not.toHaveBeenCalled();
});

test('a photo is not packed as a PNG only to be weighed', async () => {
  expect((await finish(null, 255, { 'image/png': 4000, 'image/jpeg': 1000 })).type).toBe('image/jpeg');
  expect((await finish('image/jpeg')).type).toBe('image/jpeg');
  expect(lightPng).not.toHaveBeenCalled();
});

test('a PNG that cannot be written is said to be too large, and a JPEG is saved where that will do', async () => {
  vi.mocked(lightPng).mockResolvedValue(null);
  const { CanvasLimitError } = await import('@jackofsome/image');
  await expect(finish('image/png')).rejects.toThrow(CanvasLimitError);
  expect((await finish(null)).type).toBe('image/jpeg');
});
