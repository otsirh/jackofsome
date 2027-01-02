import { degrees, PDFDocument, PDFName, PDFNumber, type PDFPage } from '@cantoo/pdf-lib';
import type { MeasureLine } from '@jackofsome/kit';
import { pageAt } from '@jackofsome/pdf';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { dragCorner, keepOnPage, linesOnPage, moved, resized, same, sameWork, sizeOf, withRoom, type InLines, type Size } from '../src/editor/place.ts';
import { exportPdf } from '../src/engine/export.ts';
import { multiply } from '../src/engine/geometry.ts';
import { readPage } from '../src/engine/read.ts';
import { BASELINE, LINE_HEIGHT } from '../src/engine/text.ts';
import type { ImageItem, Item, MarkItem, Matrix, TextItem } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const A4: Size = { width: 595, height: 842 };
/** Where a text ends that nobody has moved further. */
const [RIGHT, BOTTOM] = [595 - 12, 842 - 12];
const text: TextItem = { id: 'text', page: 0, kind: 'text', x: 100, y: 200, size: 12, text: 'Sofia,\n25 December' };
const mark: MarkItem = { id: 'mark', page: 0, kind: 'mark', mark: 'check', x: 100, y: 200, size: 14 };
const image: ImageItem = { id: 'image', page: 0, kind: 'image', src: PIXEL, x: 100, y: 200, width: 150, height: 60 };
const kinds: [string, Item][] = [['a text', text], ['a mark', mark], ['a signature', image]];

const inLines = (measure: MeasureLine): InLines => (item, page) => linesOnPage(item, page, measure);
/** Here every letter is half as wide as the font size. */
const halves = inLines((line, size) => (line.length * size) / 2);
const linesOf = (item: Item, page = A4): string[] => halves(item as TextItem, page).lines;
const place = <T extends Item>(item: T, page = A4): T => keepOnPage(item, page, halves);
/** Where the pointer or an arrow has taken it. */
const take = <T extends Item>(item: T, page = A4): T => place(moved(item, page, halves), page);
/** What was asked for after so many presses of "Larger" or "Smaller". What the page makes of that, `place` says. */
const press = <T extends Item>(item: T, larger: boolean, times = 1): T =>
  Array.from({ length: times }).reduce<T>((now) => resized(now, larger, A4, halves), item);
/** How far the item goes past the edge of its page, at most. */
const past = (item: Item, page = A4): number => {
  const { width, height } = sizeOf(item, page, halves);
  return Math.max(-item.x, -item.y, item.x + width - page.width, item.y + height - page.height);
};

describe('an item is whole on its page', () => {
  test.each(kinds)('%s can touch each edge, and not go past it', (_, item) => {
    const { width, height } = sizeOf(item, A4, halves);
    expect(take({ ...item, x: -900 })).toMatchObject({ ...item, x: 0 });
    expect(take({ ...item, y: -900 })).toMatchObject({ ...item, y: 0 });
    expect(take({ ...item, x: 900 })).toMatchObject({ ...item, x: A4.width - width });
    expect(take({ ...item, y: 900 })).toMatchObject({ ...item, y: A4.height - height });
  });

  test.each(kinds)('%s stays exactly where it was put if there is room', (_, item) => {
    expect(place(item)).toEqual(item);
  });

  test('a signature or a mark that is larger than the page is made smaller, and keeps its shape', () => {
    expect(place({ ...image, width: 1190, height: 400 })).toMatchObject({ x: 0, width: 595, height: 200 });
    expect(place({ ...mark, size: 96 }, { width: 60, height: 40 })).toMatchObject({ y: 0, size: 40 });
  });

  test('a text near the edge moves away from it while it is typed, and back when it gets shorter', () => {
    const typed = (words: string) => place({ ...text, x: 530, y: 800, text: words });
    expect(typed('Sofia')).toMatchObject({ x: 530, y: 800, size: 12 });
    expect(typed('Sofia, 25 December')).toMatchObject({ x: RIGHT - 18 * 6, y: 800, size: 12 });
    expect(typed('Sofia\n25\nDecember')).toMatchObject({ x: 530, y: BOTTOM - 3 * LINE_HEIGHT * 12, size: 12 });
    expect(typed('Sofia')).toMatchObject({ x: 530, y: 800, size: 12 });
  });

  test('a text that is typed ends where a printer still prints, and only a person takes it further', () => {
    const step = (item: TextItem, by: Partial<TextItem>) => take({ ...item, ...by });
    const typed = place({ ...text, x: 500, y: 838, text: 'Sofia, 25 December' });
    expect(typed).toMatchObject({ x: RIGHT - 18 * 6, y: BOTTOM - LINE_HEIGHT * 12 });
    // With an arrow it goes on from there, a point at a time and up to the edge.
    const arrow = step(typed, { x: typed.x + 1 });
    expect(arrow).toMatchObject({ x: typed.x + 1, y: typed.y });
    const corner = step(arrow, { x: arrow.x + 100, y: 900 });
    expect(corner).toMatchObject({ x: 595 - 18 * 6, y: 842 - LINE_HEIGHT * 12 });
    // It stays at the edge with a word more and in larger letters, and not once it has been taken away from it.
    expect(place({ ...withRoom(corner, A4, halves), text: `${corner.text}, 10:00` })).toMatchObject({ x: 595 - 25 * 6 });
    expect(place(press(corner, true))).toMatchObject({ x: 595 - 18 * 6.5, y: 842 - LINE_HEIGHT * 13 });
    const away = step(corner, { x: 400, y: 300 });
    expect(place({ ...withRoom(away, A4, halves), text: `${away.text}, 10:00 11:00 12:00` })).toMatchObject({ x: RIGHT - 31 * 6 });
    // On a label it is a twentieth of the page: here, there would be no room for the second line.
    expect(place({ ...text, x: 90, y: 40, text: 'Sofia\nPlovdiv' }, { width: 100, height: 40 })).toMatchObject({ x: 98 - 7 * 6, y: 38 - 2 * LINE_HEIGHT * 12, size: 12 });
  });
});

/** So many words of nine letters. In 12 points, a line that is as wide as A4 has room for 9 of them: 89 letters, 99 with one more. */
const words = (count: number) => Array(count).fill('абвгдежзи').join(' ');
/** What a person has typed after a click so many points from the left. */
const typed = (x: number, words: string): TextItem => ({ ...withRoom({ ...text, x, text: '' }, A4, halves), text: words });

describe('a long text goes on in the next line', () => {
  test('from where the person has clicked to the edge of the page', () => {
    // 483 points of room, for 80 letters.
    const item = typed(100, words(20));
    expect(place(item)).toEqual(item);
    expect(linesOf(item)).toEqual([words(8), words(8), words(4)]);
    // A line that the person has ended stays ended, and a word is broken only if it is longer than a line.
    expect(linesOf(typed(100, `${words(1)}\n${words(9)}\n\n${'0'.repeat(90)}`))).toEqual([words(1), words(8), words(1), '', '0'.repeat(80), '0'.repeat(10)]);
  });

  test('next to that edge it has room for thirty letters all the same, and moves away for it', () => {
    const [narrow, short] = [typed(560, words(12)), typed(560, words(3))];
    // Three words are 29 letters. They stay on one line, as any short text does.
    expect(linesOf(short)).toEqual([words(3)]);
    expect(place(short)).toMatchObject({ x: RIGHT - 29 * 6, size: 12 });
    expect(linesOf(narrow)).toEqual(Array(4).fill(words(3)));
    expect(place(narrow)).toMatchObject({ x: RIGHT - 29 * 6, size: 12 });
  });

  test('gets smaller letters only if it is higher than the page, and none that cannot be read on paper', () => {
    const sizeOfWords = (count: number) => place(typed(100, words(count))).size;
    // Of 12 points, 56 lines of 8 words have room, and of 11 points 61.
    expect([56 * 8, 56 * 8 + 1, 61 * 8, 61 * 8 + 1].map(sizeOfWords)).toEqual([12, 11, 11, 10]);
    // Of 5 points, 136 lines of 19 words.
    expect(halves(typed(100, words(136 * 19)), A4)).toMatchObject({ size: 5, isWhole: true });
    expect(halves(typed(100, words(136 * 19 + 1)), A4)).toMatchObject({ size: 5, isWhole: false });
    expect(place(typed(100, words(9999)))).toMatchObject({ x: 100, y: BOTTOM - 136 * 6, size: 5 });
  });

  test('moved, it keeps its lines, also over to a wider page', () => {
    const item = typed(100, words(20));
    const lines = linesOf(item);
    for (const to of [{ x: 0 }, { x: 900 }, { y: 0 }, { x: 5, y: 900 }]) expect(linesOf(place({ ...item, ...to }))).toEqual(lines);
    const wide = { width: 2000, height: 1500 };
    expect(linesOf(place({ ...item, x: 1500 }, wide), wide)).toEqual(lines);
    // A page has no room for more than it is wide, and back on the other one the text is as it was.
    const narrow = { width: 200, height: 400 };
    const there = place({ ...item, x: 0 }, narrow);
    expect(linesOf(there, narrow)).toEqual([...Array(6).fill(words(3)), words(2)]);
    expect(linesOf(place(there))).toEqual(lines);
  });

  test('in larger letters its lines are broken anew if they come to the edge of the page, and not before', () => {
    expect(linesOf(press(typed(100, words(20)), true))).toEqual([words(7), words(7), words(6)]);

    // A column next to the right edge, 192 points wide at most, is taken over to the left.
    const lines = Array(4).fill(words(3));
    const column = place({ ...typed(560, words(12)), x: 50 });
    for (const times of [0, 1, 5, 12, 22]) expect(linesOf(press(column, true, times)), `${times} times`).toEqual(lines);
    expect(linesOf(press(column, false, 5))).toEqual(lines);
    // At the edge it moves away from it, for as long as there is room.
    expect(place(press(column, true, 24))).toMatchObject({ x: 50, size: 36 });
    expect(place(press(column, true, 27))).toMatchObject({ x: RIGHT - 29 * 19.5, size: 39 });
    expect(linesOf(press(column, true, 27))).toEqual(lines);
    expect(linesOf(press(column, true, 28))).toEqual(Array(6).fill(words(2)));

    // One that was moved up to the edge grows to the other side.
    const there = moved({ ...typed(100, words(20)), x: 900 }, A4, halves);
    expect(linesOf(press(there, true, 2))).toEqual(linesOf(there));
    expect(place(press(there, true, 2))).toMatchObject({ x: 595 - 79 * 7, size: 14 });
  });

  test('larger and smaller again, it is as before', () => {
    for (const x of [0, 100, 400, 560]) for (const count of [1, 3, 12, 20]) for (const larger of [true, false]) {
      const item = typed(x, words(count));
      const back = press(press(item, larger, 3), !larger, 3);
      expect(linesOf(back), `${count} words at ${x}`).toEqual(linesOf(item));
      expect(same(place(back), place(item)), `${count} words at ${x}`).toBe(true);
    }
  });

  test('with letters made smaller by the page, "Smaller" goes on from them, and the lines stay', () => {
    for (const [x, count] of [[100, 700], [560, 300]] as const) {
      const item = typed(x, words(count));
      const [before, after] = [halves(item, A4), halves(press(item, false), A4)];
      expect(before.size).toBeLessThan(12);
      expect(after).toMatchObject({ size: before.size - 1, isWhole: true });
      expect(after.lines.length).toBeLessThanOrEqual(before.lines.length);
    }
  });

  test('opened again, a line that is not broken has room up to the edge from where it is now, and broken ones stay', () => {
    const next = (item: TextItem, more: string) => place({ ...withRoom(item, A4, halves), text: item.text + more });
    const signed = place({ ...typed(560, words(1)), x: 50 });
    expect(linesOf(next(signed, ` ${words(7)}`))).toEqual([words(8)]);
    const column = place({ ...typed(400, words(12)), x: 50 });
    expect(linesOf(next(column, ` ${words(1)}`))).toEqual([...Array(4).fill(words(3)), words(1)]);
    // Nothing about it has changed if it is only opened.
    for (const item of [signed, column]) expect(same(item, place(withRoom(item, A4, halves)))).toBe(true);
  });
});

describe('the sizes have limits', () => {
  test('"Smaller" stops while there is something to see and to take hold of', () => {
    expect(press(image, false, 60)).toMatchObject({ width: expect.closeTo(16), height: expect.closeTo(6.4) });
    expect(press(text, false, 60)).toMatchObject({ size: 5 });
    expect(press(mark, false, 60)).toMatchObject({ size: 5 });
  });

  test('"Larger" stops at the page', () => {
    expect(place(press(image, true, 130))).toMatchObject({ x: 0, width: expect.closeTo(595), height: expect.closeTo(238) });
    // Of 48 points, 14 lines of 23 letters have room.
    expect(place(press(typed(100, 'a'.repeat(14 * 23)), true, 130))).toMatchObject({ size: 48 });
    expect(place(press(text, true, 130))).toMatchObject({ x: RIGHT - 11 * 48, size: 96 });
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
    expect(place(press(tall, true, 130))).toMatchObject({ y: 0, height: expect.closeTo(842) });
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
    const largest = place(press(image, true, 130));
    expect(same(largest, place(press(largest, true)))).toBe(true);
    expect(same(image, place(press(image, true)))).toBe(false);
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
  const byHand = (item: Item) => moved(item, sizes[item.page]!, halves);

  for (let round = 0; round < 60; round++) {
    let item = place(pick(kinds)[1]);
    for (let step = 0; step < 60; step++) {
      const { width, height } = sizeOf(item, sizes[item.page]!, halves);
      const seen = `round ${round}, step ${step}: ${JSON.stringify(item)}`;
      expect(past(item, sizes[item.page]), seen).toBeLessThan(1e-6);
      expect(Math.max(width, height), seen).toBeGreaterThan(4.9);

      const by = pick([-10, -1, 1, 10]);
      const asked = pick<() => Item>([
        () => byHand({ ...item, x: item.x + by }),
        () => byHand({ ...item, y: item.y + by }),
        () => resized(item, by > 0, sizes[item.page]!, halves),
        () => (item.kind === 'image' ? dragCorner(item, between(-3000, 3000), sizes[item.page]!) : item),
        () => (item.kind === 'text' ? { ...withRoom(item, sizes[item.page]!, halves), text: pick([item.text + pick(['w', ' ', '\n']), item.text.slice(0, -1) || 'I']) } : item),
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
      const before = sizeOf(item, sizes[item.page]!, halves);
      const dropped = place(byHand({ ...item, page: to.page, x: to.x - roll() * before.width, y: to.y - roll() * before.height }), sizes[to.page]);
      const after = sizeOf(dropped, sizes[to.page]!, halves);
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
  const measured = inLines((line, size) => writer.layout(line).width * size);
  const items = [text, image].map((item) => keepOnPage(moved({ ...item, page: 1, x: 5000, y: 5000 }, pages[1]!, measured), pages[1]!, measured));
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

describe('a file still has the work on the screen in it', () => {
  const changes = {};
  const work = { items: [text, mark], changes };

  test('if nothing but the order is another, or a text is there that nobody has written yet', () => {
    // The text that somebody is typing comes last, and is another object at every letter.
    expect(sameWork(work, { items: [mark, { ...text }], changes })).toBe(true);
    expect(sameWork(work, { items: [...work.items, { ...text, id: 'new', text: '' }], changes })).toBe(true);
  });

  test('and not once a letter, a place, an item or a field has changed', () => {
    const others: Item[][] = [[{ ...text, text: 'Sofia' }, mark], [text, { ...mark, x: 120 }], [text], [text, mark, image], [text, image]];
    for (const items of others) expect(sameWork(work, { items, changes })).toBe(false);
    expect(sameWork(work, { ...work, changes: {} })).toBe(false);
  });
});
