import type { OutputType } from '@jackofsome/image';
import { afterEach, expect, test, vi } from 'vitest';
import type { Rect } from '../src/shapes.ts';
import { open, pageWithRoomFor, type Color } from './page.ts';

afterEach(() => void vi.unstubAllGlobals());

const SKIN: Color = [200, 120, 80, 255];
const WHOLE: Rect = { x: 0, y: 0, width: 60, height: 40 };

interface Way {
  /** How many bytes the image would take in each of the two types, and how many it took in its own file. */
  png: number;
  jpeg: number;
  own: number;
  /** Which of them it should be, if its file has told. */
  type?: OutputType | null;
  view?: Rect;
  color?: Color;
}
async function finish({ png, jpeg, own, type = null, view = WHOLE, color = SKIN }: Way) {
  pageWithRoomFor(Infinity).weights = { 'image/png': png, 'image/jpeg': jpeg };
  const { renderImage } = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
  const { blob, capped } = await renderImage({ ...WHOLE, at: () => color } as unknown as ImageBitmap, [], view, type, own);
  expect(capped).toBe(false);
  return { type: blob.type, ...open(blob) };
}

test('where the file does not say what it has lost, the weight tells a photo from a screenshot', async () => {
  // Letters and drawings are not much heavier as a PNG, however small the file was made.
  expect((await finish({ png: 2300, jpeg: 1000, own: 250 })).type).toBe('image/png');
  expect((await finish({ png: 4400, jpeg: 1000, own: 600 })).type).toBe('image/jpeg');
  // Nor is a photo that has lost nothing so far, beside its own file.
  expect((await finish({ png: 7000, jpeg: 1000, own: 4000 })).type).toBe('image/png');
});

test('a part of an image comes out in the type that all of it would', async () => {
  const part = { ...WHOLE, width: 30, height: 20 };
  expect((await finish({ png: 7000, jpeg: 1000, own: 4 * 600, view: part })).type).toBe('image/jpeg');
  expect((await finish({ png: 7000, jpeg: 1000, own: 4 * 4000, view: part })).type).toBe('image/png');
});

test('where the file does say, nothing is weighed', async () => {
  expect((await finish({ png: 1, jpeg: 1000, own: 250, type: 'image/jpeg' })).type).toBe('image/jpeg');
  expect((await finish({ png: 9000, jpeg: 1000, own: 250, type: 'image/png' })).type).toBe('image/png');
});

test('what is see-through is a PNG, whatever it weighs', async () => {
  const picture = await finish({ png: 9000, jpeg: 1000, own: 250, color: [200, 120, 80, 130] });
  expect(picture.type).toBe('image/png');
  expect(picture.at(30, 20)).toEqual([200, 120, 80, 130]);
});

test('without room for the heavier file, there is still the lighter one', async () => {
  expect(await finish({ png: 0, jpeg: 1000, own: 250 })).toMatchObject({ type: 'image/jpeg', width: 60, height: 40 });
});
