import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { AreaShape, Rect } from '../src/shapes.ts';
import { pageWithRoomFor, type Color, type Picture } from './page.ts';

let drawScene: typeof import('../src/draw.ts').drawScene;
beforeAll(async () => {
  pageWithRoomFor(Infinity);
  ({ drawScene } = await import('../src/draw.ts')); // Asks the page for a canvas as soon as it is loaded.
});
afterAll(() => void vi.unstubAllGlobals());

const WHITE: Color = [255, 255, 255, 255];
const BLACK: Color = [20, 20, 20, 255];
const RED: Color = [255, 0, 0, 255];
const CLEAR: Color = [0, 0, 0, 0];

type Look = Picture['at'];
/** Any colour at every pixel, and the same ones on every run. */
const noise = (x: number, y: number, solid = 255): Color => {
  const mess = Math.imul(Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663), 0x9e3779b1) >>> 4;
  return [mess & 255, (mess >> 8) & 255, (mess >> 16) & 255, solid];
};
/** A page with a lot of writing: ink on a quarter of it. */
const written = (paper: Color, ink: Color): Look => (x, y) => (noise(x, y)[0] < 64 ? ink : paper);

const area = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const mark = (kind: AreaShape['kind'], where: Rect): AreaShape => ({ id: kind, kind, color: 'rgb(255 210 31)', size: 4, unit: 1, ...where });
const hide = (x: number, y: number, width: number, height: number) => mark('hide', area(x, y, width, height));
const touches = (one: Rect, x: number, y: number) => x + 1 > one.x && x < one.x + one.width && y + 1 > one.y && y < one.y + one.height;

const IMAGE = area(0, 0, 200, 150);
interface Way {
  view?: Rect;
  size?: { width: number; height: number };
  quality?: 'low' | 'high';
}
/** An image that looks like this with these marks on it: all of it, and at its full size, if nothing else is said. */
function show(look: Look, marks: AreaShape[], image = IMAGE, { view = image, size: { width, height } = view, quality = 'low' }: Way = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height }) as HTMLCanvasElement & Picture;
  drawScene(canvas.getContext('2d')!, { ...image, at: look } as unknown as ImageBitmap, marks, view, quality);
  return canvas;
}
const pixelsOf = (picture: Picture) =>
  Array.from({ length: picture.width * picture.height }, (_, place) => picture.at(place % picture.width, Math.floor(place / picture.width)).join(' '));

test('images that differ only in what cannot be seen come out the same', () => {
  let seed = 1;
  const roll = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  for (let round = 0; round < 80; round++) {
    const image = area(0, 0, 12 + roll(12), 12 + roll(12));
    const [left, top] = [roll(5), roll(5)];
    const view = roll(2) ? image : area(left, top, image.width - left - roll(5), image.height - top - roll(5));
    const marks = Array.from({ length: 1 + roll(4) }, (_, at) =>
      mark(at === 0 || roll(3) ? 'hide' : 'marker', area(roll(240) / 10 - 2, roll(240) / 10 - 2, roll(100) / 10, roll(100) / 10)));
    const seen = (x: number, y: number) => touches(view, x, y) && !marks.some((one) => one.kind === 'hide' && touches(one, x, y));
    const scale = roll(3) ? (30 + roll(70)) / 100 : 1;
    const size = { width: Math.ceil(view.width * scale), height: Math.ceil(view.height * scale) };
    const solid = roll(4) ? 255 : 160;
    for (const quality of ['low', 'high'] as const) {
      const [light, dark, clear] = [WHITE, BLACK, CLEAR].map((secret) =>
        pixelsOf(show((x, y) => (seen(x, y) ? noise(x, y, solid) : secret), marks, image, { view, size, quality })));
      expect(dark, `round ${round} at ${quality} quality`).toEqual(light);
      expect(clear, `round ${round} at ${quality} quality`).toEqual(light);
    }
  }
});

test('nor does it show where two pieces of a large image meet', () => {
  // They do at 1024, and the box moves over that place.
  for (let left = 990; left < 1060; left += 5) {
    const box = hide(left, 12, 20, 8);
    for (const quality of ['low', 'high'] as const) {
      const [light, dark] = [WHITE, BLACK].map((secret) => {
        const picture = show((x, y) => (touches(box, x, y) ? secret : noise(x, y)), [box], area(0, 0, 2000, 30), { size: { width: 800, height: 12 }, quality });
        // From left of the box to right of it, in the rows above it and beside it.
        return pixelsOf({ width: 30, height: 2, at: (x, y) => picture.at(Math.round(left * 0.4) - 10 + x, y + 3) });
      });
      expect(dark, `box at ${left}, ${quality} quality`).toEqual(light);
    }
  }
});

test('a box covers every pixel that it touches, and no other', () => {
  const picture = show(noise, [hide(20.9, 30.1, 40.2, 9.8)]);
  const wrong = [];
  for (let y = 25; y < 45; y++) {
    for (let x = 15; x < 70; x++) {
      const covered = x >= 20 && x < 62 && y >= 30 && y < 40;
      if (String(picture.at(x, y)) !== String(covered ? picture.at(40, 35) : noise(x, y))) wrong.push([x, y]);
    }
  }
  expect(wrong).toEqual([]);
});

test('so it does in a smaller file, where one pixel stands for several', () => {
  // The box is on the pixels from 20 to 61 and from 30 to 40. Those become 13.4 to 40.9 and 20 to 26.7.
  const picture = show(noise, [hide(20.4, 30.2, 40, 9.7)], IMAGE, { size: { width: 134, height: 100 }, quality: 'high' });
  const box = String(picture.at(25, 23));
  for (const [x, y] of [[13, 20], [40, 20], [13, 26], [40, 26]] as const) expect(String(picture.at(x, y))).toBe(box);
  for (const [x, y] of [[12, 23], [41, 23], [25, 19], [25, 27]] as const) expect(String(picture.at(x, y))).not.toBe(box);
});

test('a thin strip left open between two boxes shows on the screen, and not only in the file', () => {
  for (let left = 60; left < 65; left++) {
    const boxes = [hide(10, 50, left - 10, 12), hide(left + 2, 50, 60, 12)];
    const strip = area(left, 50, 2, 12);
    const picture = show((x, y) => (touches(strip, x, y) ? BLACK : WHITE), boxes, IMAGE, { size: { width: 120, height: 90 } });
    const row = Array.from({ length: 120 }, (_, x) => picture.at(x, 33)[0]);
    expect(Math.min(...row), `strip at ${left}`).toBeLessThan(200);
  }
});

/** The colour that the first of these boxes gets. */
function colorOf(look: Look, boxes: AreaShape[], image?: Rect, view?: Rect): Color {
  const [{ x, y, width, height }] = boxes as [AreaShape];
  return show(look, boxes, image, { view }).at(Math.floor(x + width / 2) - (view?.x ?? 0), Math.floor(y + height / 2) - (view?.y ?? 0));
}

test('a box takes the colour of the page around it, and not that of the writing', () => {
  for (const [paper, ink] of [[WHITE, BLACK], [BLACK, WHITE]] as const) {
    expect(colorOf(written(paper, ink), [hide(60, 50, 70, 12)])).toEqual(paper);
    // In a corner of the image, the page is on two sides of it only.
    expect(colorOf(written(paper, ink), [hide(-5, -5, 70, 12)])).toEqual(paper);
    expect(colorOf(written(paper, ink), [hide(150, 140, 70, 12)])).toEqual(paper);
  }
});

test('a line right at the side of the box, such as the frame of a field, does not colour it', () => {
  for (const [times, line] of [[1, 2], [10, 10]] as const) {
    const [x, y, width, height] = [60 * times, 50 * times, 70 * times, 12 * times];
    const frame = area(x - line, y - line, width + 2 * line, height + 2 * line);
    expect(colorOf((x, y) => (touches(frame, x, y) ? BLACK : WHITE), [hide(x, y, width, height)], area(0, 0, 200 * times, 150 * times))).toEqual(WHITE);
  }
});

test('in a row or on a button that is a little higher than the box, it is the colour of those', () => {
  const blue: Color = [47, 129, 247, 255];
  const row = area(0, 46, 200, 20);
  const button = area(50, 47, 90, 18);
  for (const place of [row, button]) expect(colorOf((x, y) => (touches(place, x, y) ? blue : WHITE), [hide(60, 50, 70, 12)])).toEqual(blue);
});

test('on a photo it is a colour from between the ones around it', () => {
  const [red, green, blue, solid] = colorOf((x, y) => [x, y, 90, 255], [hide(60, 50, 80, 40)]);
  expect(Math.abs(red - 100)).toBeLessThan(15);
  expect(Math.abs(green - 70)).toBeLessThan(15);
  expect([blue, solid]).toEqual([90, 255]);
});

test('no box takes its colour from what another one hides', () => {
  // The first one is shut in by the others on every side, and then it lies inside a larger one.
  const shutIn = [hide(60, 50, 30, 12), hide(90, 50, 30, 12), hide(30, 50, 35, 12), hide(55, 40, 40, 10), hide(55, 62, 40, 20)];
  const inside = [hide(60, 50, 30, 12), hide(20, 20, 120, 90)];
  for (const boxes of [shutIn, inside]) {
    expect(colorOf((x, y) => (boxes.some((one) => touches(one, x, y)) ? RED : WHITE), boxes)).toEqual(WHITE);
  }
});

test('nor from the lines between them, if those are all there is to be seen next to it', () => {
  // The cells of a table, hidden one by one, and first the one in the middle.
  const cells = [92, 60, 124].flatMap((x) => [64, 50, 78].map((y) => hide(x, y, 30, 12)));
  const table = area(58, 48, 98, 44);
  expect(colorOf((x, y) => (touches(table, x, y) ? BLACK : WHITE), cells)).toEqual(WHITE);
});

test('nor from what is cropped away', () => {
  const view = area(50, 40, 90, 40);
  expect(colorOf((x, y) => (touches(view, x, y) ? WHITE : RED), [hide(50, 40, 90, 30)], IMAGE, view)).toEqual(WHITE);
});

test('a box with nothing to be seen around it is grey, and none is see-through', () => {
  const grey = [128, 128, 128, 255];
  expect(colorOf(() => RED, [hide(-10, -10, 300, 300)])).toEqual(grey);
  expect(colorOf(() => CLEAR, [hide(60, 50, 70, 12)])).toEqual(grey);
  // Transparent on all sides but one.
  expect(colorOf((x) => (x < 60 ? RED : CLEAR), [hide(60, 50, 70, 12)])).toEqual(RED);
});

test('where the page may not read the image, a box is grey, and the image is still drawn', () => {
  const { createElement } = document;
  vi.spyOn(document, 'createElement').mockImplementation(() => Object.assign(createElement('canvas'), {
    getImageData() {
      throw new Error('Not allowed');
    },
  }));
  const picture = show(() => RED, [hide(60, 50, 70, 12), mark('marker', area(60, 80, 70, 12))]);
  vi.restoreAllMocks();
  expect(picture.at(95, 56)).toEqual([128, 128, 128, 255]);
  expect(picture.at(10, 10)).toEqual(RED);
});

test('what was drawn before the box is covered with it, and what is drawn later lies on top', () => {
  const image = area(0, 0, 60, 40);
  const [box, highlight] = [hide(10.3, 10.2, 30, 12), mark('marker', area(10.3, 10.2, 30, 12))];
  for (const size of [image, { width: 22, height: 15 }]) {
    const drawn = (...marks: AreaShape[]) => pixelsOf(show(noise, marks, image, { size, quality: 'high' }));
    expect(drawn(highlight, box)).toEqual(drawn(box));
    expect(drawn(box, highlight)).not.toEqual(drawn(box));
  }
});

test('a cropped view has every mark in the same place', () => {
  const marks = [mark('marker', area(60, 50, 40, 12.5)), hide(70.5, 65, 50, 9.5)];
  const view = area(55, 45, 60, 30);
  const [whole, part] = [IMAGE, view].map((view) => show(written(WHITE, BLACK), marks, IMAGE, { view }));
  expect(pixelsOf(part!)).toEqual(pixelsOf({ ...view, at: (x, y) => whole!.at(view.x + x, view.y + y) }));
});

test('a picture that is made smaller in pieces has no seams', () => {
  /** A row under the box. */
  const row = (marks: AreaShape[]) => {
    const picture = show(noise, marks, area(0, 0, 6000, 40), { size: { width: 4500, height: 30 }, quality: 'high' });
    return Array.from({ length: 4500 }, (_, x) => picture.at(x, 25));
  };
  const atOnce = row([]);
  const off = row([hide(10, 5, 20, 10)]).flatMap((color, x) => color.map((value, channel) => Math.abs(value - atOnce[x]![channel]!)));
  expect(Math.max(...off)).toBeLessThanOrEqual(1); // Rounding can go the other way.
});

test('a highlight leaves dark writing dark, and shows on a dark page too', () => {
  const highlight = mark('marker', area(60, 50, 70, 12));
  /** The red of the paper and of the writing under the highlight. */
  const under = (paper: Color, ink: Color) => {
    const picture = show(written(paper, ink), [highlight]);
    const places = Array.from({ length: 70 }, (_, at) => at + 60);
    return [paper, ink].map((color) => picture.at(places.find((x) => written(paper, ink)(x, 55) === color)!, 55)[0]);
  };
  expect(under(WHITE, BLACK)).toEqual([255, 20]);
  const [paper, writing] = under(BLACK, WHITE);
  expect(paper).toBeGreaterThan(80);
  expect(writing).toBe(255);
});

test('a highlight shows on a box too, and goes by the one on top', () => {
  // One box lies on the light half of the image and the other one on the dark half, and the highlight where they overlap.
  const [light, dark] = [hide(10, 40, 100, 30), hide(80, 40, 100, 30)];
  const under = (...boxes: AreaShape[]) => show((x) => (x < 95 ? WHITE : BLACK), [...boxes, mark('marker', area(85, 45, 20, 15))]).at(95, 52);
  expect(under(light, dark)).toEqual([102, 87, 24, 255]);
  expect(under(dark, light)).toEqual([255, 221, 87, 255]);
});
