import { CanvasLimitError, safeSize, type OutputType } from '@jackofsome/image';
import { afterEach, expect, test, vi } from 'vitest';
import type { AreaShape, Rect } from '../src/shapes.ts';

afterEach(() => void vi.unstubAllGlobals());

interface Drawn extends Rect {
  /** Red, green, blue and how solid. */
  color: number[];
}
const PHOTO = [200, 180, 160, 255];
const covers = (one: Rect, x: number, y: number) => x > one.x && x < one.x + one.width && y > one.y && y < one.y + one.height;

/**
 * A page in a browser with room for this many pixels on a canvas. A larger one takes drawing without
 * a word and stays empty, and a file is written of it all the same: it says what had been drawn, and where.
 */
function pageWithRoomFor(pixels: number) {
  class Canvas {
    width = 0;
    height = 0;
    drawn: Drawn[] = [];
    fillStyle = 'rgb(0 0 0)';
    from = { x: 0, y: 0, scaleX: 1, scaleY: 1 };
    kept: (typeof this.from)[] = [];
    getContext = () => this;
    get canvas() {
      return this;
    }
    beginPath() {}
    rect() {}
    clip() {}
    save() {
      this.kept.push({ ...this.from });
    }
    restore() {
      this.from = this.kept.pop()!;
    }
    scale(x: number, y: number) {
      this.from.scaleX *= x;
      this.from.scaleY *= y;
    }
    translate(x: number, y: number) {
      this.from.x += x * this.from.scaleX;
      this.from.y += y * this.from.scaleY;
    }
    put(x: number, y: number, width: number, height: number, color: number[]) {
      const { from } = this;
      if (this.width * this.height > pixels) return;
      this.drawn.push({ x: from.x + x * from.scaleX, y: from.y + y * from.scaleY, width: width * from.scaleX, height: height * from.scaleY, color });
    }
    fillRect(x: number, y: number, width: number, height: number) {
      this.put(x, y, width, height, [...this.fillStyle.match(/\d+/g)!.map(Number), 255]);
    }
    clearRect(x: number, y: number, width: number, height: number) {
      this.drawn = this.drawn.filter((one) => !covers({ x, y, width, height }, one.x + one.width / 2, one.y + one.height / 2));
    }
    drawImage(image: ImageBitmap, x: number, y: number, ...rest: number[]) {
      // Of a part of the photo, only its colour is looked at.
      if (rest.length) this.put(0, 0, this.width, this.height, PHOTO);
      else this.put(x, y, image.width, image.height, PHOTO);
    }
    getImageData(left: number, top: number, width: number, height: number) {
      const pixels = Array.from({ length: width * height }, (_, at) =>
        this.drawn.findLast((one) => covers(one, left + (at % width) + 0.5, top + Math.floor(at / width) + 0.5))?.color ?? [0, 0, 0, 0]);
      return { data: pixels.flat() };
    }
    toBlob(done: (blob: Blob) => void, type: string) {
      done(new Blob([JSON.stringify({ width: this.width, height: this.height, drawn: this.drawn })], { type }));
    }
  }
  vi.stubGlobal('document', { createElement: () => new Canvas() });
}

const hide: AreaShape = { id: 'hide', kind: 'hide', color: '#000000', size: 4, x: 3000, y: 1000, width: 600, height: 400 };
const whole = (width: number, height: number): Rect => ({ x: 0, y: 0, width, height });

/** What a photo of this size comes out as, with a part of it hidden. */
async function finish(photo: Rect, view = photo, type: OutputType = 'image/jpeg') {
  const { renderImage } = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
  const { blob, capped } = await renderImage(photo as unknown as ImageBitmap, [hide], view, type);
  return { capped, type: blob.type, ...(JSON.parse(await blob.text()) as { width: number; height: number; drawn: Drawn[] }) };
}

/** An older iPhone. */
const PHONE = 4096 * 4096;

test('where there is room for it, the image comes out at its full size', async () => {
  pageWithRoomFor(Infinity);
  expect(await finish(whole(6000, 4000), undefined, 'image/png')).toEqual({
    capped: false, type: 'image/png', width: 6000, height: 4000,
    drawn: [{ ...whole(6000, 4000), color: PHOTO }, { x: 3000, y: 1000, width: 600, height: 400, color: PHOTO }],
  });
});

test('where there is not, it comes out smaller, with everything in its place', async () => {
  pageWithRoomFor(PHONE);
  const { capped, width, height, drawn: [photo, hidden] } = await finish(whole(6000, 4000));
  expect({ capped, width, height }).toEqual({ capped: true, ...safeSize({ width: 6000, height: 4000 }) });
  // The photo from one edge to the other, and what is hidden on the same part of it: from half its width and a quarter of its height.
  expect(photo).toMatchObject({ x: 0, y: 0, width: expect.closeTo(width), height: expect.closeTo(height) });
  expect(hidden).toMatchObject({ x: expect.closeTo(width / 2), y: expect.closeTo(height / 4), width: expect.closeTo(width / 10), height: expect.closeTo(height / 10) });
});

test('so does a part that is still too large, and a small one keeps its full size', async () => {
  pageWithRoomFor(PHONE);
  const large = await finish(whole(6000, 4000), { x: 600, y: 0, width: 5400, height: 4000 });
  expect(large).toMatchObject({ capped: true, ...safeSize({ width: 5400, height: 4000 }) });
  expect(large.drawn[1]).toMatchObject({ x: expect.closeTo((large.width * (3000 - 600)) / 5400), y: expect.closeTo(large.height / 4) });
  const small = await finish(whole(6000, 4000), { x: 2900, y: 900, width: 1000, height: 800 });
  expect(small).toMatchObject({ capped: false, width: 1000, height: 800 });
  expect(small.drawn[1]).toMatchObject({ x: 100, y: 100, width: 600, height: 400 });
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
