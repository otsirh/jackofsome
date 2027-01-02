import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { keepOnPage, linesOnPage, moved, resized, same, sizeOf, withRoom, withText, type InLines, type Size } from '../src/editor/place.ts';
import { findBlanks, snapToBlank } from '../src/engine/blanks.ts';
import { exportPdf } from '../src/engine/export.ts';
import { multiply } from '../src/engine/geometry.ts';
import { readPage } from '../src/engine/read.ts';
import type { Matrix, TextItem } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';
import { loadFont } from './font-files.ts';

const A4: Size = { width: 595, height: 842 };
/** Here every letter is half as wide as the font size. */
const halves: InLines = (item, page) => linesOnPage(item, page, (line, size) => (line.length * size) / 2);
const place = (item: TextItem, page = A4) => keepOnPage(item, page, halves);
/** The box that opens where somebody has clicked. */
const open = (x: number, y = 200, page = A4): TextItem =>
  withRoom({ id: 'text', page: 0, kind: 'text', x, right: x, y, size: 12, text: '' }, page, halves);
const type = (item: TextItem, text: string, page = A4) => withText(item, text, page);
/** From where to where a text goes. */
const sides = (item: TextItem, page = A4) => {
  const { x } = place(item, page);
  return [x, x + sizeOf(item, page, halves).width];
};

/** How many letters each line has. The marks that give a line its direction are none. */
const lengths = (item: TextItem, page: Size) => halves(item, page).lines.map((line) => line.replace(/[\u200e\u200f]/g, '').length);

const HEBREW = 'ישראל ישראלי';

describe('a text that is read from the right', () => {
  test('begins where the click was and grows to the left, and any other to the right', () => {
    for (const text of ['מ', 'ישראל', HEBREW, 'محمد أحمد', 'شارع 12, Sofia', '12 شارع']) expect(sides(type(open(485), text)), text).toEqual([485 - text.length * 6, 485]);
    for (const text of ['', '12', 'I', 'Ivan', 'Ivan ישראל']) expect(sides(type(open(485), text)), text).toEqual([485, 485 + text.length * 6]);
  });

  test('and so does a number or a date on a line of a form that is read from the right', () => {
    const start: TextItem = { ...open(485), isOnLineFromRight: true };
    for (const text of ['', '7', '25.12.2026', '+359 888 123', HEBREW]) expect(sides(type(start, text)), text).toEqual([485 - text.length * 6, 485]);
    for (const text of ['I', 'Ivan', '7 Ivan']) expect(sides(type(start, text)), text).toEqual([485, 485 + text.length * 6]);
    // Also in larger letters, with more of them, and where a person has taken it.
    const number = type(start, '482913');
    expect(sides(resized(number, true, A4, halves))[1]).toBe(485);
    const taken = moved({ ...place(number), x: 200 }, A4, halves);
    expect(sides(taken)).toEqual([200, 236]);
    expect(sides(type(taken, '48291355'))).toEqual([188, 236]);
  });

  test('changes sides with its first letter, and is back as it was without it', () => {
    const words = Array(30).fill('ישראלי').join(' ');
    let item = open(400);
    for (const [text, lines] of [['12', 1], ['12 א', 1], [words, 4], ['', 1], ['a'.repeat(60), 2], [words, 4]] as const) {
      item = type(item, text);
      expect(item, text).toEqual(type(open(400), text));
      expect(halves(item, A4).lines, text).toHaveLength(lines);
    }
    // The lines go on as far as there is room on that side: to 12 points from the edge.
    expect(sides(item)[0]).toBeGreaterThanOrEqual(12);
    expect(sides(item)[1]).toBe(400);
  });

  test('is for the left side of its page what any other is for the right one, whatever is done with it', () => {
    /** So many letters of a text in words of nine. */
    const words = (letter: string, letters: number) => Array(Math.ceil(letters / 10)).fill(letter.repeat(9)).join(' ').slice(0, letters);
    for (const page of [A4, { width: 842, height: 595 }, { width: 226, height: 300 }]) {
      const byHand = (item: TextItem, by: [number, number]) => {
        const { x, y } = place(item, page);
        return moved({ ...place(item, page), x: x + by[0], y: y + by[1] }, page, halves);
      };
      for (const letters of [1, 9, 29, 120, 1200, 20_000]) for (const start of [2, 100, 300, page.width - 20]) {
        const pair: [TextItem, TextItem] = [type(open(start, 200, page), words('a', letters), page), type(open(page.width - start, 200, page), words('א', letters), page)];
        const steps: [string, (item: TextItem, side: 1 | -1) => TextItem][] = [
          ['typed', (item) => item],
          ['larger', (item) => resized(item, true, page, halves)],
          ['moved on', (item, side) => byHand(item, [side * 40, 30])],
          ['larger', (item) => resized(resized(item, true, page, halves), true, page, halves)],
          ['taken to the edge where it ends', (item, side) => byHand(item, [side * 900, 0])],
          ['opened, with more', (item) => type(withRoom(item, page, halves), `${item.text}${item.text.slice(0, 7)}`, page)],
          ['taken to the other edge', (item, side) => byHand(item, [side * -900, 900])],
          ['smaller', (item) => resized(item, false, page, halves)],
        ];
        for (const [name, act] of steps) {
          [pair[0], pair[1]] = [act(pair[0], 1), act(pair[1], -1)];
          const [one, other] = [place(pair[0], page), place(pair[1], page)];
          const where = `${name}: ${letters} letters at ${start} of ${page.width}`;
          const { width } = sizeOf(one, page, halves);
          expect(other.x, where).toBeCloseTo(page.width - one.x - width, 6);
          expect([other.y, other.size], where).toEqual([one.y, one.size]);
          expect(lengths(pair[1], page), where).toEqual(lengths(pair[0], page));
        }
      }
    }
  });

  test('keeps its right side when it gets longer or larger later on, and after it was moved', () => {
    const item = type(open(485), HEBREW);
    const away = moved({ ...place(item), x: 200, y: 300 }, A4, halves);
    const right = 200 + 12 * 6;
    expect(sides(away)).toEqual([200, right]);
    for (const [from, side] of [[item, 485], [away, right]] as const) {
      expect(sides(type(withRoom(from, A4, halves), `${HEBREW} 1`))[1]).toBe(side);
      expect(sides(resized(from, true, A4, halves))).toEqual([side - 12 * 6.5, side]);
    }
    // Cleared and written anew the other way round, it begins at the same place.
    expect(sides(type(away, 'Ivan'))).toEqual([right, right + 24]);
  });

  test('is another one in the file once it was moved, and the same without that', () => {
    const item = type(open(485), HEBREW);
    expect(same(item, type(open(485), HEBREW))).toBe(true);
    // Its left side stands now where the click was.
    expect(same(item, moved({ ...place(item), x: 485 }, A4, halves))).toBe(false);
    const step = (from: TextItem, by: number) => moved({ ...place(from), x: place(from).x + by }, A4, halves);
    expect(same(item, step(step(item, 10), -10))).toBe(true);
    // At the edge an arrow changes nothing.
    const atEdge = step(item, -900);
    expect(same(place(atEdge), place(step(atEdge, -1)))).toBe(true);
    // Where any other would begin if it was read from the right cannot be seen.
    expect(same(type(open(485), 'Ivan'), { ...type(open(485), 'Ivan'), right: 9 })).toBe(true);
  });

  test('without a place for that it begins at its left side, like those from before', () => {
    const { right: _, ...old } = type(open(300), HEBREW);
    expect(place(old)).toEqual(old);
    expect(place(withText(old, `${HEBREW} ${HEBREW}`, A4))).toMatchObject({ x: 300 });
  });
});

describe('a printed line', () => {
  const line = { x: 100, width: 300, baseline: 200, size: 10 };
  const starts = (x: number, blank = line) => {
    const start = snapToBlank([blank], x, 199)!;
    return [start.x, start.right];
  };

  test('has its start at the right end for a text from the right, and elsewhere that begins at the click', () => {
    expect([395, 361, 405].map((x) => starts(x))).toEqual([[395, 398], [361, 398], [405, 398]]);
    expect([359, 250, 141].map((x) => starts(x))).toEqual([[359, 359], [250, 250], [141, 141]]);
  });

  test('has a number go to the left from its start, and in a form in two languages only at that end', () => {
    const from = (begins?: 'right' | 'both') => [110, 250, 395].map((x) => snapToBlank([{ ...line, begins }], x, 199)!.isFromRight);
    expect(from()).toEqual([false, false, false]);
    expect(from('right')).toEqual([true, true, true]);
    expect(from('both')).toEqual([false, false, true]);
  });

  test('has the text along it at the left end too, and not over the label of another line', () => {
    expect([95, 110, 139].map((x) => starts(x))).toEqual([[102, undefined], [102, undefined], [102, undefined]]);
    // A short one has both ends within reach.
    expect(starts(110, { ...line, width: 30 })).toEqual([101.5, 128.5]);
  });

  test('is found to the left of its label, also if the two are one piece of text', async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(await loadFont('base'));
    const page = doc.addPage([600, 800]);
    const lines = ['שם: ........................................', 'שם משפחה: ....', 'א. שם פרטי ....... שם משפחה .......'];
    lines.forEach((text, row) => page.drawText(text, { x: 50, y: 700 - 40 * row, size: 10, font }));
    const width = (text: string) => font.widthOfTextAtSize(text, 10);
    const opened = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
    const found = (await findBlanks(await opened.getPage(1), width)).map(({ x, width }) => [x, x + width].map((side) => Number(side.toFixed(1))));
    const whole = 50 + width(lines[2]!);
    const first = whole - width('א. שם פרטי ');
    expect(found).toEqual([
      [50, 50 + width('.'.repeat(40))], [50, 50 + width('....')], [first - width('.......'), first], [50, 50 + width('.......')],
    ].map((sides) => sides.map((side) => Number(side.toFixed(1)))));
  });
});

test('a printed line is known to be from the right by the label beside it, and without one by the rest of the page', async () => {
  const dots = '.'.repeat(20);
  /** What is found on a page that says this, one under the other. Each line of it is made of pieces: where each begins, and what it says. */
  const begins = async (...rows: [x: number, text: string][][]) => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(await loadFont('base'));
    const page = doc.addPage([600, 800]);
    for (const [row, pieces] of rows.entries()) for (const [x, text] of pieces) page.drawText(text, { x, y: 700 - 40 * row, size: 10, font });
    const opened = await getDocument({ data: await doc.save(), verbosity: 0 }).promise;
    return (await findBlanks(await opened.getPage(1), (text) => font.widthOfTextAtSize(text, 10))).map(({ begins = 'left' }) => begins);
  };
  const width = 20 * 2.78;
  const right: [number, string] = [205 + width, 'תאריך:'];
  const left: [number, string] = [160, 'Date: '];
  const line: [number, string] = [200, dots];
  const sentence: [number, string] = [50, 'אני החתום מטה מאשר כי כל הפרטים נכונים'];
  // In one piece, in two, and with a colon of its own.
  expect(await begins([[200, `תאריך: ${dots}`]], [line, right], [line, [203 + width, ':'], [208 + width, 'תאריך']])).toEqual(['right', 'right', 'right']);
  expect(await begins([[200, `Date: ${dots}`]], [left, line])).toEqual(['left', 'left']);
  // Two lines with their labels, in one piece and in four.
  expect(await begins([[100, `עיר ${dots} רחוב ${dots}`]], [line, right, [300, dots], [305 + width, 'עיר']])).toEqual(['right', 'right', 'right', 'right']);
  expect(await begins([[100, `City ${dots} Street ${dots}`]], [sentence])).toEqual(['left', 'left']);
  // A form in two languages has a label at either end.
  expect(await begins([left, line, right])).toEqual(['both']);
  // The next line of an address has none.
  expect(await begins([sentence], [line])).toEqual(['right']);
  expect(await begins([sentence], [left, line])).toEqual(['left']);
  expect(await begins([line])).toEqual(['left']);
});

const ARABIC = 'محمد أحمد عبد الله';
test.each<[string, string, number]>([
  ['Arabic', ARABIC, 0],
  ['Hebrew', HEBREW, 0],
  ['Arabic with digits and Latin letters', 'شارع 12, Sofia BG', 0],
  ['several lines', `${ARABIC}\nمحمد\nشارع 12`, 0],
  ['a page that is turned', ARABIC, 90],
  ['a very long text', Array(40).fill(ARABIC).join(' '), 0],
])('in the file it ends at the same place on the right: %s', async (_, text, turn) => {
  const doc = await PDFDocument.create();
  doc.addPage([A4.width, A4.height]).setRotation(degrees(turn));
  const source = await doc.save();
  const opened = await getDocument({ data: source.slice(), verbosity: 0 }).promise;
  const info = await readPage(await opened.getPage(1), 0, [], {});

  const writer = await TextWriter.create(await PDFDocument.create(), loadFont, 'ar');
  await writer.prepare([text]);
  const inFonts: InLines = (item, page) => linesOnPage(item, page, (line, size) => writer.layout(line, item.text).width * size);
  const item = withText(withRoom({ id: 'text', page: 0, kind: 'text', x: 485, right: 485, y: 200, size: 12, text: '' }, info, inFonts), text, info);
  const placed = keepOnPage(item, info, inFonts);
  const { lines, width } = inFonts(item, info);
  const bytes = await exportPdf({
    bytes: source, password: null, pages: [info], widgets: [], changes: {}, items: [{ ...placed, text: lines.join('\n') }], loadFont, lang: 'ar',
  });

  const page = await (await getDocument({ data: bytes, verbosity: 0 }).promise).getPage(1);
  const view = page.getViewport({ scale: 1 }).transform as Matrix;
  const rows = new Map<number, [left: number, right: number]>();
  for (const piece of (await page.getTextContent()).items) {
    if (!('str' in piece) || piece.str.trim() === '') continue;
    const [, , , , x, y] = multiply(view, piece.transform as Matrix);
    const [left, right] = rows.get(Math.round(y)) ?? [Infinity, -Infinity];
    rows.set(Math.round(y), [Math.min(left, x), Math.max(right, x + piece.width)]);
  }
  expect(rows.size).toBe(lines.length);
  for (const [row, [, right]] of rows) expect(right, `the line at ${row}`).toBeCloseTo(485, 0);
  const left = Math.min(...[...rows.values()].map(([left]) => left));
  expect(left).toBeCloseTo(485 - width, 0);
  expect(left).toBeGreaterThanOrEqual(12);
});
