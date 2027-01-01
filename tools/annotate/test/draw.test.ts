import { CanvasLimitError, safeSize, type OutputType } from '@jackofsome/image';
import { afterEach, expect, test, vi } from 'vitest';
import { wholePixels, type AreaShape, type Rect } from '../src/shapes.ts';
import { open, pageWithRoomFor, type Color, type Picture } from './page.ts';

afterEach(() => void vi.unstubAllGlobals());

const hide: AreaShape = { id: 'hide', kind: 'hide', color: '#000000', size: 4, unit: 1, x: 3000, y: 1000, width: 600, height: 400 };
const whole = (width: number, height: number): Rect => ({ x: 0, y: 0, width, height });

/** On the photo, every pixel says where it is: it has its x in place of red and its y in place of green. In blue, there are stripes. */
const place = (x: number, y: number): Color => [x, y, x % 2 ? 255 : 0, 255];

/** What a photo of this size comes out as, with a part of it hidden. */
async function finish(photo: Rect, view = photo, type: OutputType = 'image/jpeg', at = place) {
  const { renderImage } = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
  const { blob, capped } = await renderImage({ ...photo, at } as unknown as ImageBitmap, [hide], view, type);
  return { capped, type: blob.type, ...open(blob) };
}

/** How many pixels of the photo the finished image is off, at the worst place along its upper and its left edge. */
function shift({ width, height, at }: Picture, view: Rect): number {
  const along = Array.from({ length: width }, (_, x) => at(x, 0)[0] - (view.x + ((x + 0.5) * view.width) / width - 0.5));
  const down = Array.from({ length: height }, (_, y) => at(0, y)[1] - (view.y + ((y + 0.5) * view.height) / height - 0.5));
  return [...along, ...down].reduce((most, off) => Math.max(most, Math.abs(off)), 0);
}

/** The part of the finished image that has the colour of this pixel, from there on in every direction. */
function boxAround({ at }: Picture, x: number, y: number): Rect {
  const color = String(at(x, y));
  const reach = (stepX: number, stepY: number) => {
    let steps = 0;
    while (String(at(x + stepX * (steps + 1), y + stepY * (steps + 1))) === color) steps++;
    return steps;
  };
  const [left, top] = [x - reach(-1, 0), y - reach(0, -1)];
  return { x: left, y: top, width: x + reach(1, 0) + 1 - left, height: y + reach(0, 1) + 1 - top };
}

/** An older iPhone. */
const PHONE = 4096 * 4096;

test('where there is room for it, the image comes out at its full size', async () => {
  pageWithRoomFor(Infinity);
  const photo = whole(6000, 4000);
  const picture = await finish(photo, undefined, 'image/png');
  expect(picture).toMatchObject({ capped: false, type: 'image/png', width: 6000, height: 4000 });
  expect(shift(picture, photo)).toBe(0);
  expect(boxAround(picture, 3300, 1200)).toEqual({ x: 3000, y: 1000, width: 600, height: 400 });
});

test('where there is not, it comes out smaller, with everything in its place', async () => {
  pageWithRoomFor(PHONE);
  const photo = whole(6000, 4000);
  const picture = await finish(photo);
  const { width, height } = picture;
  expect(picture).toMatchObject({ capped: true, ...safeSize({ width: 6000, height: 4000 }) });
  // The photo from one edge to the other, and what is hidden on the same part of it: from half its width and a quarter of its height.
  expect(shift(picture, photo)).toBeLessThan(1);
  // At the best quality, stripes this thin become one colour.
  const stripes = Array.from({ length: 1000 }, (_, x) => picture.at(x + 100, 100)[2]);
  expect(Math.max(...stripes) - Math.min(...stripes)).toBeLessThan(30);
  const box = wholePixels({ x: width / 2, y: height / 4, width: width / 10, height: height / 10 });
  expect(boxAround(picture, Math.round(width * 0.55), Math.round(height * 0.3))).toEqual(box);
});

test('so does a part that is still too large, and a small one keeps its full size', async () => {
  pageWithRoomFor(PHONE);
  const part = { x: 600, y: 0, width: 5400, height: 4000 };
  const large = await finish(whole(6000, 4000), part);
  expect(large).toMatchObject({ capped: true, ...safeSize({ width: 5400, height: 4000 }) });
  expect(shift(large, part)).toBeLessThan(1);
  const { width, height } = large;
  const left = (width * (3000 - 600)) / 5400;
  expect(boxAround(large, Math.round(width / 2), Math.round(height * 0.3))).toEqual(wholePixels({ x: left, y: height / 4, width: width / 9, height: height / 10 }));

  const detail = { x: 2900, y: 900, width: 1000, height: 800 };
  const small = await finish(whole(6000, 4000), detail);
  expect(small).toMatchObject({ capped: false, width: 1000, height: 800 });
  expect(shift(small, detail)).toBe(0);
  expect(boxAround(small, 400, 300)).toEqual({ x: 100, y: 100, width: 600, height: 400 });
});

test('what is hidden makes no difference to the file, at its full size or smaller', async () => {
  for (const room of [Infinity, PHONE]) {
    pageWithRoomFor(room);
    const [one, other] = await Promise.all([0, 255].map((secret) => finish(whole(6000, 4000), undefined, 'image/png', (x, y) =>
      (x >= 3000 && x < 3600 && y >= 1000 && y < 1400 ? [secret, secret, secret, 255] : place(x, y)))));
    const { x, y, width, height } = boxAround(one!, Math.round(one!.width * 0.55), Math.round(one!.height * 0.3));
    // Along each side of the box, its last pixels and the three next to it. Nothing further away could be tinted.
    const rim = ({ at }: Picture) => [0, 1, 2, 3].flatMap((off) => [
      ...Array.from({ length: width }, (_, along) => [at(x + along, y - off), at(x + along, y + height - 1 + off)].join(' ')),
      ...Array.from({ length: height }, (_, along) => [at(x - off, y + along), at(x + width - 1 + off, y + along)].join(' ')),
    ]);
    expect(rim(other!)).toEqual(rim(one!));
  }
});

test('an image longer than its format has room for comes out shorter', async () => {
  pageWithRoomFor(Infinity);
  expect(await finish(whole(1000, 70_000))).toMatchObject({ capped: true, ...safeSize({ width: 1000, height: 70_000 }) });
  // PNG has room for it.
  expect(await finish(whole(1000, 70_000), undefined, 'image/png')).toMatchObject({ capped: false, height: 70_000 });
});

test('where there is no room even for the smaller one, nothing comes out', async () => {
  pageWithRoomFor(1_000_000);
  await expect(finish(whole(6000, 4000))).rejects.toThrow(CanvasLimitError);
  await expect(finish(whole(1600, 1200))).rejects.toThrow(CanvasLimitError);
});
