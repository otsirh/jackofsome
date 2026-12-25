import { degrees, PDFDocument, PDFName, PDFNumber, type PDFPage } from '@cantoo/pdf-lib';
import { pageAt } from '@jackofsome/pdf';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { dragCorner, keepOnPage, resized, same, sizeOf, type LineWidth, type Size } from '../src/editor/place.ts';
import { exportPdf } from '../src/engine/export.ts';
import { multiply } from '../src/engine/geometry.ts';
import { readPage } from '../src/engine/read.ts';
import { BASELINE, LINE_HEIGHT } from '../src/engine/text.ts';
import type { ImageItem, Item, MarkItem, Matrix, TextItem } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const A4: Size = { width: 595, height: 842 };
const text: TextItem = { id: 'text', page: 0, kind: 'text', x: 100, y: 200, size: 12, text: 'Sofia,\n25 December' };
const mark: MarkItem = { id: 'mark', page: 0, kind: 'mark', mark: 'check', x: 100, y: 200, size: 14 };
const image: ImageItem = { id: 'image', page: 0, kind: 'image', src: PIXEL, x: 100, y: 200, width: 150, height: 60 };
const kinds: [string, Item][] = [['a text', text], ['a mark', mark], ['a signature', image]];

/** Here every letter is half as wide as the font size. */
const halves: LineWidth = (line) => line.length / 2;
const place = <T extends Item>(item: T, page = A4): T => keepOnPage(item, page, halves);
const press = (item: Item, larger: boolean, times: number): Item =>
  Array.from({ length: times }).reduce<Item>((now) => place(resized(now, larger)), item);
/** How far the item goes past the edge of its page, at most. */
const past = (item: Item, page = A4): number => {
  const { width, height } = sizeOf(item, halves);
  return Math.max(-item.x, -item.y, item.x + width - page.width, item.y + height - page.height);
};

describe('an item is whole on its page', () => {
  test.each(kinds)('%s can touch each edge, and not go past it', (_, item) => {
    const { width, height } = sizeOf(item, halves);
    expect(place({ ...item, x: -900 })).toEqual({ ...item, x: 0 });
    expect(place({ ...item, y: -900 })).toEqual({ ...item, y: 0 });
    expect(place({ ...item, x: 900 })).toEqual({ ...item, x: A4.width - width });
    expect(place({ ...item, y: 900 })).toEqual({ ...item, y: A4.height - height });
  });

  test.each(kinds)('%s stays exactly where it was put if there is room', (_, item) => {
    expect(place(item)).toEqual(item);
  });

  test('what is larger than the page is made smaller, and keeps its shape', () => {
    expect(place({ ...image, width: 1190, height: 400 })).toMatchObject({ x: 0, width: 595, height: 200 });
    expect(place({ ...text, text: 'a'.repeat(200) })).toMatchObject({ x: 0, size: 5.95 });
    expect(place({ ...mark, size: 96 }, { width: 60, height: 40 })).toMatchObject({ y: 0, size: 40 });
  });

  test('a text near the edge moves away from it while it is typed, and back when it gets shorter', () => {
    const typed = (words: string) => place({ ...text, x: 540, y: 800, text: words });
    expect(typed('Sofia')).toMatchObject({ x: 540, y: 800, size: 12 });
    expect(typed('Sofia, 25 December')).toMatchObject({ x: 595 - 18 * 6, y: 800, size: 12 });
    expect(typed('Sofia\n25\nDecember')).toMatchObject({ x: 540, y: 842 - 3 * LINE_HEIGHT * 12, size: 12 });
    expect(typed('Sofia')).toMatchObject({ x: 540, y: 800, size: 12 });
  });
});

describe('the sizes have limits', () => {
  test('"Smaller" stops while there is something to see and to take hold of', () => {
    expect(press(image, false, 60)).toMatchObject({ width: expect.closeTo(16), height: expect.closeTo(6.4) });
    expect(press(text, false, 60)).toMatchObject({ size: 5 });
    expect(press(mark, false, 60)).toMatchObject({ size: 5 });
  });

  test('"Larger" stops at the page', () => {
    expect(press(image, true, 130)).toMatchObject({ x: 0, width: expect.closeTo(595), height: expect.closeTo(238) });
    expect(press({ ...text, text: 'a'.repeat(50) }, true, 130)).toMatchObject({ x: 0, size: expect.closeTo(595 / 25) });
    expect(press(text, true, 130)).toMatchObject({ x: 595 - 11 * 48, size: 96 });
    expect(press(mark, true, 130)).toMatchObject({ x: 100, size: 96 });
  });

  test('the corner stops at the same sizes, and the corner opposite to it stays in place', () => {
    const dragged = (item: ImageItem, by: number) => {
      const { x, y, width, height } = dragCorner(item, by, A4);
      return [x, y, width, height].map((value) => Number(value.toFixed(6)));
    };
    expect(dragged(image, 20)).toEqual([100, 200, 170, 68]);
    expect(dragged(image, -900)).toEqual([100, 200, 16, 6.4]);
    expect(dragged(image, 900)).toEqual([100, 200, 495, 198]);
    expect(dragged({ ...image, y: 762 }, 900)).toEqual([100, 762, 200, 80]);
  });

  test('they are the same for a tall and thin signature', () => {
    const tall = { ...image, width: 2, height: 90 };
    expect(press(tall, false, 60)).toMatchObject({ height: expect.closeTo(16) });
    expect(press(tall, true, 130)).toMatchObject({ y: 0, height: expect.closeTo(842) });
    expect(dragCorner(tall, -900, A4).height).toBeCloseTo(16);
    expect(dragCorner(tall, 900, A4).height).toBeCloseTo(842 - 200);
  });

  test('what is already below them, in a small field for one, does not grow at "Smaller"', () => {
    const initials = { ...image, width: 10, height: 4 };
    expect(press(initials, false, 3)).toEqual(initials);
    expect(dragCorner(initials, -900, A4)).toEqual(initials);
    expect(press({ ...text, size: 3 }, false, 3)).toMatchObject({ size: 3 });
  });

  test('at the limit there is no change to undo, and a letter more is one', () => {
    const largest = press(image, true, 130);
    expect(same(largest, place(resized(largest, true)))).toBe(true);
    expect(same(image, place(resized(image, true)))).toBe(false);
    expect(same({ ...text, text: '1.0001' }, { ...text, text: '1.0002' })).toBe(false);
  });
});

/** Always the same row of numbers from 0 to 1, so that what goes wrong once goes wrong again. */
function dice(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('no row of drags, arrows, sizes and letters loses an item', () => {
  const roll = dice(2026);
  const between = (least: number, most: number) => least + roll() * (most - least);
  const pick = <T>(values: T[]): T => values[Math.floor(roll() * values.length)]!;
  const sizes: Size[] = [A4, { width: 842, height: 595 }, { width: 226, height: 300 }, { width: 40, height: 30 }, { width: 2000, height: 1500 }];
  const sight = { left: 0, top: 60, right: 1200, bottom: 900 };

  for (let round = 0; round < 60; round++) {
    let item = place(pick(kinds)[1]);
    for (let step = 0; step < 60; step++) {
      const { width, height } = sizeOf(item, halves);
      const seen = `round ${round}, step ${step}: ${JSON.stringify(item)}`;
      expect(past(item, sizes[item.page]), seen).toBeLessThan(1e-6);
      expect(Math.max(width, height), seen).toBeGreaterThan(4.9);

      const by = pick([-10, -1, 1, 10]);
      const asked = pick<() => Item>([
        () => ({ ...item, x: item.x + by }),
        () => ({ ...item, y: item.y + by }),
        () => resized(item, by > 0),
        () => (item.kind === 'image' ? dragCorner(item, between(-3000, 3000), sizes[item.page]!) : item),
        () => (item.kind === 'text' ? { ...item, text: pick([item.text + pick(['w', ' ', '\n']), item.text.slice(0, -1) || 'I']) } : item),
      ])();
      item = place(asked, sizes[asked.page]);

      // Taken by some point of it to anywhere, with the pages in one column that is scrolled and zoomed to anywhere.
      const scale = between(0.2, 6);
      const left = between(-2000, 900);
      let top = between(-9000, 900);
      const boxes = sizes.map((size) => {
        const box = { left, top, right: left + size.width * scale, bottom: top + size.height * scale };
        top = box.bottom + 20;
        return box;
      });
      const pages = boxes.map((box) => ({ getBoundingClientRect: () => box }) as HTMLElement);
      const to = pageAt(between(-3000, 4000), between(-3000, 4000), pages, scale, sight);
      const before = sizeOf(item, halves);
      const dropped = place({ ...item, page: to.page, x: to.x - roll() * before.width, y: to.y - roll() * before.height }, sizes[to.page]);
      const after = sizeOf(dropped, halves);
      if (to.seen && after.width === before.width) {
        const [x, y] = [boxes[to.page]!.left + dropped.x * scale, boxes[to.page]!.top + dropped.y * scale];
        const shown = [x + after.width * scale - sight.left, sight.right - x, y + after.height * scale - sight.top, sight.bottom - y];
        expect(Math.min(...shown), `${seen}, dropped at ${JSON.stringify(dropped)}`).toBeGreaterThan(0);
      }
      if (roll() < 0.3) item = dropped;
    }
  }
});

/** The texts and pictures that a page of the file shows: their place from its top left corner, as the reader sees it. */
async function shownOn(bytes: Uint8Array, index: number) {
  const page = await (await getDocument({ data: bytes.slice(), verbosity: 0 }).promise).getPage(index + 1);
  const view = page.getViewport({ scale: 1 }).transform as Matrix;
  const texts = (await page.getTextContent()).items.flatMap((item) => {
    if (!('str' in item) || item.str.trim() === '') return [];
    const [across, , , , x, baseline] = multiply(view, item.transform as Matrix);
    return [{ text: item.str, upright: across > 0, x, baseline, right: x + item.width * Math.hypot(view[0], view[1]) }];
  });

  const pictures: { x: number; y: number; right: number; bottom: number }[] = [];
  const { fnArray, argsArray } = await page.getOperatorList();
  let now = view;
  const before: Matrix[] = [];
  for (const [step, operator] of fnArray.entries()) {
    if (operator === OPS.save) before.push(now);
    if (operator === OPS.restore) now = before.pop()!;
    if (operator === OPS.transform) now = multiply(now, argsArray[step] as Matrix);
    if (operator !== OPS.paintImageXObject) continue;
    const [a, b, c, d, e, f] = now;
    pictures.push({ x: Math.min(e, e + a + c), y: Math.min(f, f + b + d), right: Math.max(e, e + a + c), bottom: Math.max(f, f + b + d) });
  }
  return { texts, pictures };
}

test.each<[string, [number, number], (page: PDFPage) => void]>([
  ['the same as the first', [595, 842], () => {}],
  ['turned on its side', [595, 842], (page) => page.setRotation(degrees(90))],
  ['cropped and turned the other way', [600, 800], (page) => {
    page.setCropBox(100, 120, 300, 260);
    page.setRotation(degrees(270));
  }],
  ['as narrow as a receipt', [140, 300], () => {}],
  ['measured in units of two points', [300, 200], (page) => page.node.set(PDFName.of('UserUnit'), PDFNumber.of(2))],
])('what is taken into the far corner of another page is whole in the file, on that page only: %s', async (_, size, shape) => {
  const doc = await PDFDocument.create();
  doc.addPage([A4.width, A4.height]);
  shape(doc.addPage(size));
  const source = await doc.save();
  const opened = await getDocument({ data: source.slice(), verbosity: 0 }).promise;
  const pages = [await readPage(await opened.getPage(1), 0, [], {}), await readPage(await opened.getPage(2), 1, [], {})];

  const loadFont = async () => new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
  const writer = await TextWriter.create(await PDFDocument.create(), loadFont, 'en');
  const items = [text, image].map((item) =>
    keepOnPage({ ...item, page: 1, x: 5000, y: 5000 }, pages[1]!, (line, whole) => writer.layout(line, whole).width));
  const bytes = await exportPdf({ bytes: source, password: null, pages, widgets: [], changes: {}, items, loadFont, lang: 'en' });

  expect(await shownOn(bytes, 0)).toEqual({ texts: [], pictures: [] });
  const { texts, pictures } = await shownOn(bytes, 1);
  const { width, height } = pages[1]!;
  expect(texts.map((line) => line.text)).toEqual(['Sofia,', '25 December']);
  expect(texts.every((line) => line.upright && line.x >= 0)).toBe(true);
  expect(texts[1]!.right).toBeCloseTo(width, 1);
  expect(texts[1]!.baseline).toBeCloseTo(height - (LINE_HEIGHT - BASELINE) * 12, 1);
  expect(pictures).toHaveLength(1);
  expect(pictures[0]).toMatchObject({ right: expect.closeTo(width, 1), bottom: expect.closeTo(height, 1) });
  expect(pictures[0]!.x).toBeCloseTo(width - Math.min(150, width), 1);
});
