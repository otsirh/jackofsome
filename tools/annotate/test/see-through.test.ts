import type { OutputType } from '@jackofsome/image';
import { afterEach, expect, test, vi } from 'vitest';
import type { AreaShape, Rect } from '../src/shapes.ts';
import { open, pageWithRoomFor, type Color, type Picture } from './page.ts';

afterEach(() => void vi.unstubAllGlobals());

const CLEAR: Color = [0, 0, 0, 0];
const SKIN: Color = [200, 120, 80, 255];
const EDGE: Color = [200, 120, 80, 130];

const area = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const mark = (kind: AreaShape['kind'], where: Rect): AreaShape => ({ id: kind, kind, color: 'rgb(255 210 31)', size: 4, unit: 1, ...where });

const IMAGE = area(0, 0, 60, 40);
/** Somebody lifted out of a photo: nothing around them, and an edge that is half there. */
const cutOut = (x: number, y: number): Color => (x < 20 || x >= 40 || y < 10 || y >= 30 ? CLEAR : x === 20 ? EDGE : SKIN);

interface Way {
  marks?: AreaShape[];
  view?: Rect;
  type?: OutputType;
  image?: Rect;
}
/** What an image that looks like this comes out as. If nothing else is said, it was a photo, and all of it is saved. */
async function finish(at: Picture['at'], { marks = [], image = IMAGE, view = image, type = 'image/jpeg' }: Way = {}) {
  pageWithRoomFor(Infinity);
  const { renderImage } = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
  const { blob, capped } = await renderImage({ ...image, at } as unknown as ImageBitmap, marks, view, type);
  return { capped, type: blob.type, ...open(blob) };
}

test('a photo with something see-through in it comes out as a PNG, and looks the same', async () => {
  const picture = await finish(cutOut);
  expect(picture).toMatchObject({ type: 'image/png', capped: false, width: 60, height: 40 });
  for (const [x, y] of [[0, 0], [59, 39], [20, 20], [21, 20], [39, 29]] as const) expect(picture.at(x, y), `at ${x}, ${y}`).toEqual(cutOut(x, y));
  // One pixel is enough.
  expect((await finish((x, y) => (x === 59 && y === 39 ? EDGE : SKIN))).type).toBe('image/png');
});

test('one that is solid everywhere stays a JPEG', async () => {
  expect((await finish(() => SKIN)).type).toBe('image/jpeg');
  // And what was not a photo stays what it was.
  expect((await finish(() => SKIN, { type: 'image/png' })).type).toBe('image/png');
});

test('so does one whose see-through parts are not in the finished picture: cropped away, or hidden', async () => {
  const inside = area(21, 10, 19, 20);
  expect(await finish(cutOut, { view: inside })).toMatchObject({ type: 'image/jpeg', width: 19, height: 20 });
  expect((await finish(cutOut, { view: { ...inside, x: 20 } })).type).toBe('image/png');
  const hole = (x: number, y: number) => (x >= 5 && x < 10 && y >= 5 && y < 10 ? CLEAR : SKIN);
  expect((await finish(hole, { marks: [mark('hide', area(5, 5, 5, 5))] })).type).toBe('image/jpeg');
  // A marker lets through what is under it, and there is nothing.
  expect((await finish(hole, { marks: [mark('marker', area(5, 5, 5, 5))] })).type).toBe('image/png');
});

test('a JPEG has white where the picture is not quite solid, and not black', async () => {
  const picture = await finish(() => [200, 120, 80, 252]);
  expect(picture.type).toBe('image/jpeg');
  expect(picture.at(30, 20)).toEqual([201, 122, 82, 255]);
});

test('a photo too long for a JPEG keeps its size if it is saved as a PNG anyway', async () => {
  const image = area(0, 0, 1000, 70_000);
  expect(await finish((_, y) => (y < 2000 ? CLEAR : SKIN), { image })).toMatchObject({ type: 'image/png', capped: false, height: 70_000 });
});
