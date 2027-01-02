import { PDFDict, PDFDocument, PDFName, PDFObjectParser, PDFString } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { exportPdf } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { FieldValue, Matrix, Widget } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';
import { loadFont } from './font-files.ts';

const LINES = '/FT /Tx /Ff 4096';
const LINE = '/FT /Tx';
const style = (size: number) => `/DA (/Helv ${size} Tf 0 g)`;

/** A field, written as in a PDF, and how wide and high it is. */
type Given = [field: string, width: number, height: number];

/** A row of text in a field: where it starts and ends, measured from the left, and its baseline, from the top. */
interface Row { text: string; left: number; right: number; baseline: number; size: number }

interface Filled {
  rows: Row[];
  value: string;
  /** The size that Preview and Safari draw the text in. */
  asked: number;
}

/** Fills in these fields. `form` is what the file says about all of them. */
async function save(fields: Given[], valueOf: (widget: Widget) => FieldValue, form = ''): Promise<Uint8Array> {
  const made = await PDFDocument.create();
  const { context } = made;
  const high = rowOf(fields);
  const page = made.addPage([Math.max(...fields.map(([, width]) => width)) + 20, high * fields.length]);
  const parsed = (source: string) => PDFObjectParser.forBytes(new TextEncoder().encode(source), context).parseObject() as PDFDict;
  const refs = fields.map(([field, width, height], index) => {
    const name = field.includes('/T ') ? '' : `/T (${index})`;
    const bottom = bottomOf(fields, index);
    return context.register(parsed(`<< /Type /Annot /Subtype /Widget /F 4 ${name} /Rect [10 ${bottom} ${10 + width} ${bottom + height}] ${field} >>`));
  });
  page.node.set(PDFName.of('Annots'), context.obj(refs));
  const all = parsed(`<< ${form} >>`);
  all.set(PDFName.of('Fields'), context.obj(refs));
  made.catalog.set(PDFName.of('AcroForm'), all);
  const bytes = await made.save({ updateFieldAppearances: false });

  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const widgets: Widget[] = [];
  const pages = [await readPage(await doc.getPage(1), 0, widgets, {})];
  const changes = Object.fromEntries(widgets.map((widget) => [widget.field, valueOf(widget)]));
  return exportPdf({ bytes, password: null, pages, widgets, changes, items: [], loadFont, lang: 'en' });
}

/** The fields stand one above the other, each in as much room as the highest needs. */
const rowOf = (fields: Given[]) => Math.max(...fields.map(([, , height]) => height)) + 20;
const bottomOf = (fields: Given[], index: number) => 10 + rowOf(fields) * index;

/** Fills in these fields, and tells what the finished file shows in each. */
async function fill(fields: Given[], valueOf: (widget: Widget) => FieldValue): Promise<Filled[]> {
  const saved = await save(fields, valueOf);
  // What a reader draws for the fields becomes a part of the page, and then its text can be read with its places.
  const flat = await PDFDocument.load(saved);
  const places = flat.getForm().getFields().flatMap((field) => field.acroField.getWidgets().map(({ dict }) => ({ field, dict })));
  const about = places.map(({ field, dict }) => ({
    bottom: dict.lookup(PDFName.of('Rect'))!.toString().match(/[\d.]+/g)!.map(Number)[1]!,
    value: 'getText' in field ? (field as { getText(): string | undefined }).getText() ?? '' : '',
    asked: Number(/([\d.]+) Tf/.exec(dict.lookup(PDFName.of('DA'), PDFString).decodeText())![1]),
  }));
  flat.getForm().flatten({ updateFieldAppearances: false });
  const { items } = await (await (await getDocument({ data: await flat.save(), verbosity: 0 }).promise).getPage(1)).getTextContent();
  return fields.map(([, , height], index) => {
    const bottom = bottomOf(fields, index);
    const rows: Row[] = [];
    for (const item of items) {
      if (!('str' in item) || item.str === '') continue;
      const [a, b, , , x, y] = item.transform as Matrix;
      if (y < bottom - 5 || y > bottom + height + 5) continue;
      const [left, baseline] = [x - 10, bottom + height - y];
      const row = rows.find((other) => Math.abs(other.baseline - baseline) < 0.5);
      if (!row) rows.push({ text: item.str, left, right: left + item.width, baseline, size: Math.hypot(a, b) });
      // The parts stand in the text as they stand next to each other, from left to right.
      else if (left < row.left) Object.assign(row, { text: item.str + row.text, left });
      else Object.assign(row, { text: row.text + item.str, right: left + item.width });
    }
    const { value, asked } = about.find((one) => one.bottom === bottom)!;
    return { rows, value, asked };
  });
}
const textOf = ({ rows }: Filled) => rows.map(({ text }) => text);

const LEASE = 'The tenant pays the rent by bank transfer on the first working day of every month, together with the costs for water, heating and the lift.';
const NUMBER = 'BG80BNBG96611020345678BG80BNBG96611020345678 and so on until the end';

describe('a text that is typed into a field', () => {
  test('has all the lines that have room, as far apart as on the screen', async () => {
    const [filled] = await fill([[`${LINES} ${style(12)}`, 200, 146]], () => 'abcdefghij'.split('').join('\n'));
    expect(textOf(filled!)).toEqual('abcdefghij'.split(''));
    for (const [index, { baseline, size, left }] of filled!.rows.entries()) {
      expect(size).toBeCloseTo(12);
      // The first line is 3 points from the top, and its letters stand 11.2 points lower.
      expect(baseline).toBeCloseTo(3 + 11.16 + 14 * index, 1);
      expect(left).toBeCloseTo(3);
    }
  });

  test('goes on in the next line with a word that is longer than the field', async () => {
    const [filled] = await fill([[`${LINES} ${style(12)}`, 160, 62]], () => NUMBER);
    const rows = filled!.rows;
    // Nothing is missing, and the number fills every line that it does not end in.
    expect(textOf(filled!).join('')).toBe(NUMBER);
    expect(rows).toHaveLength(3);
    for (const [index, { left, right, size }] of rows.entries()) {
      expect(size).toBeCloseTo(12);
      expect(left).toBeCloseTo(3);
      expect(right).toBeLessThan(157.1);
      if (index < 2) expect(right).toBeGreaterThan(145);
    }
  });

  test.each<[string, Given, string]>([
    ['one line, 12 points', [`${LINE} ${style(12)}`, 300, 20], LEASE.slice(0, 90)],
    ['one line of any size', [`${LINE} ${style(0)}`, 300, 20], LEASE.slice(0, 90)],
    ['one line in the middle', [`${LINE} ${style(12)} /Q 1`, 300, 20], LEASE.slice(0, 90)],
    ['one line on the right, with a frame', [`${LINE} ${style(12)} /Q 2 /MK << /BC [0] >> /BS << /W 4 >>`, 300, 24], LEASE.slice(0, 90)],
    ['several lines, 12 points', [`${LINES} ${style(12)}`, 300, 48], `${LEASE} ${LEASE}`],
    ['several lines of any size', [`${LINES} ${style(0)}`, 300, 48], `${LEASE} ${LEASE}`],
    ['several lines on the right', [`${LINES} ${style(12)} /Q 2`, 300, 48], `${LEASE} ${LEASE}`],
    ['several lines and a long number', [`${LINES} ${style(12)}`, 160, 40], NUMBER],
    ['letters larger than the field is high', [`${LINE} ${style(20)}`, 300, 14], 'The tenant'],
  ])('is whole in its field, in smaller letters: %s', async (_, given, text) => {
    const [field, width, height] = given;
    const [{ rows, value, asked }] = await fill([given], () => text) as [Filled];
    expect(value).toBe(text);
    // Where a line is broken, its last space is left out.
    expect(rows.map((row) => row.text).join('').replaceAll(' ', '')).toBe(text.replaceAll(' ', ''));
    const { size } = rows[0]!;
    expect(size).toBeLessThan(Number(/([\d.]+) Tf/.exec(field)![1]) || 11);
    expect(size).toBeGreaterThanOrEqual(5);
    // Preview and Safari are told the same size.
    expect(asked).toBeCloseTo(size);
    const inset = field.includes('/W 4') ? 4 : 0;
    for (const row of rows) {
      expect(row.left, row.text).toBeGreaterThan(inset + 0.9);
      expect(row.right, row.text).toBeLessThan(width - inset - 0.9);
      expect(row.baseline - 0.905 * size, row.text).toBeGreaterThan(inset - 0.1);
      expect(row.baseline + 0.212 * size, row.text).toBeLessThan(height - inset + 0.1);
    }
  });

  // How far the letters go up and down at a size of 1, as Chromium, Firefox and WebKit measure it.
  test.each([
    ['Khmer', 'ប្រ៊ីស្តុន', 1.016, 0.54],
    ['Kannada', 'ಸಂಸ್ಕೃತ', 0.79, 0.525],
    ['Lao', 'ນ້ຳເຜິ້ງ', 1.107, 0.174],
  ])('is not cut off above or below, although its letters go further than ours: %s', async (_, text, above, below) => {
    for (const [frame, inset] of [['', 0], ['/MK << /BC [0] >> /BS << /W 2 >>', 2]] as const) {
      const [{ rows: [row], asked }] = await fill([[`${LINE} ${style(14)} ${frame}`, 300, 16]], () => text) as [Filled];
      const { baseline, size } = row!;
      // They are as large as they can be there: on one side they go up to the edge.
      expect(Math.min(baseline - above * size, 16 - baseline - below * size)).toBeCloseTo(inset, 2);
      expect(asked).toBeCloseTo(size);
    }
  });

  test('keeps its size in a low field for several lines, but Preview, which would cut it, is told a smaller one', async () => {
    const [{ rows, asked }] = await fill([[`${LINES} ${style(12)}`, 100, 16]], () => 'Щерю') as [Filled];
    expect(rows).toMatchObject([{ text: 'Щерю', size: expect.closeTo(12) }]);
    expect(rows[0]!.baseline - 0.905 * 12).toBeGreaterThan(0);
    expect(rows[0]!.baseline + 0.212 * 12).toBeLessThan(16);
    expect(asked).toBe(9);
  });

  // Each has just enough room for its 12 points. The last number is how wide it is on a Mac, at a size of 1.
  test.each([
    ['Latin', 'James Kovacs', 82, 6.503],
    ['Cyrillic', 'Иванова Мария', 93, 7.314],
    ['Chinese', '北京朝阳有限公司', 100, 8],
    ['Thai', 'สมชาย ใจดี', 57, 4.921],
    ['Ethiopic', 'ሰላማዊት ተስፋዬ', 76, 7.397],
  ])('is whole in Preview and Safari too, which would leave out the last word of a name in %s letters', async (_, text, width, wide) => {
    const [{ rows: [row], asked }] = await fill([[`${LINE} ${style(12)}`, width, 20]], () => text) as [Filled];
    expect(row!.size).toBeCloseTo(12);
    // They leave three points empty on each side, and have letters of their own.
    expect(12 * wide).toBeGreaterThan(width - 2 * 3);
    expect(Math.round(asked) * wide).toBeLessThanOrEqual(width - 2 * 3);
    expect(asked).toBeGreaterThanOrEqual(8);
  });

  test('is cut only where even letters of 5 points have no room, and the whole of it is still what the field holds', async () => {
    const long = LEASE.repeat(3);
    const [line, lines] = await fill([[`${LINE} ${style(12)} /Q 2`, 100, 20], [`${LINES} ${style(12)}`, 100, 40]], () => long) as [Filled, Filled];
    for (const { value, rows, asked } of [line, lines]) {
      expect(value).toBe(long);
      expect(asked).toBe(5);
      expect(rows[0]!.size).toBeCloseTo(5);
      // What is seen of it is its start, also if the form wants it on the right.
      expect(rows[0]!.left).toBeCloseTo(rows.length > 1 ? 3 : 1.5);
      expect(long.startsWith(rows[0]!.text)).toBe(true);
    }
    expect(lines.rows).toHaveLength(5);
  });

  test('has a size of its own in each of the places that show it', async () => {
    const places = [[200, 20], [90, 20], [90, 50]].map(([width, height]): Given => [`/T (name) ${LINE} ${style(12)}`, width!, height!]);
    // One field with three places. The last one has room for several lines, but the field has only one.
    const filled = await fill(places, () => 'Щерю Ъгълов, жрец');
    for (const [index, size] of [12, 9, 9].entries()) expect(filled[index]!.rows).toMatchObject([{ text: 'Щерю Ъгълов, жрец', size: expect.closeTo(size) }]);
    // Preview has no room for 9 points there, and draws it in 8.
    expect(filled.map(({ asked }) => asked)).toEqual([12, 8, 8]);
  });

  // In Hindi or Bengali it takes some milliseconds to lay out a line. There are hundreds of tries for a page of text.
  test('is made to fit without measuring any line twice', async () => {
    const layout = vi.spyOn(TextWriter.prototype, 'layout');
    onTestFinished(() => layout.mockRestore());
    const [{ rows }] = await fill([[`${LINES} ${style(12)}`, 300, 48]], () => `${LEASE} ${LEASE}`) as [Filled];
    // What has no text around it is a letter that is measured for the font that Preview is told.
    const lines = layout.mock.calls.flatMap(([line, around]) => (around ? [line] : []));
    // The lines that are drawn at last are laid out for that once more.
    expect(lines).toHaveLength(new Set(lines).size + rows.length);
  });

  test('is on the left, in the middle or on the right, as the form says', async () => {
    const filled = await fill([0, 1, 2].flatMap((side): Given[] => [[`${LINE} ${style(12)} /Q ${side}`, 100, 20], [`${LINES} ${style(12)} /Q ${side}`, 100, 40]]), () => 'Иван');
    const wide = filled[0]!.rows[0]!.right - 3;
    const lefts = [3, 3, 50 - wide / 2, 50 - wide / 2, 97 - wide, 97 - wide];
    expect(filled.map(({ rows }) => rows[0]!.left)).toEqual(lefts.map((left) => expect.closeTo(left, 1)));
  });

  test('is read from the right in Arabic, also on a line that has nothing Arabic in it', async () => {
    // "The address is in the city of Sofia." The last word has a line to itself, and its full stop still is where the sentence ends: on the left.
    const [filled] = await fill([[`${LINES} ${style(12)}`, 88, 60]], () => 'العنوان في مدينة Sofia.');
    expect(textOf(filled!).at(-1)).toBe('.Sofia');
  });

  test('has a cell for each letter where the form asks for that', async () => {
    const [filled] = await fill([[`/FT /Tx /Ff 16777216 /MaxLen 10 ${style(12)}`, 200, 20]], () => '7501011234');
    expect(filled!.rows).toHaveLength(1);
    // Ten cells of 20 points: the digits are 6.7 points wide and stand in the middle.
    expect(filled!.rows[0]!.left).toBeCloseTo(10 - 3.34, 1);
    expect(filled!.rows[0]!.right).toBeCloseTo(190 + 3.34, 1);
  });
});

describe('the font that a field names for Preview and Safari, which draw its text anew,', () => {
  /** The font that the saved form has under the name that the field gives, and all the names it has. */
  const fontIn = async (form: string) => {
    const doc = await PDFDocument.load(await save([[`${LINE} ${style(12)}`, 100, 20]], () => 'Щерю', form));
    const { dict } = doc.getForm().getTextField('0').acroField;
    const [, name] = /\/(\S+) 12 Tf/.exec(dict.lookup(PDFName.of('DA'), PDFString).decodeText())!;
    const fonts = doc.getForm().acroForm.dict.lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
    return { name: name!, font: fonts.lookup(PDFName.of(name!), PDFDict), names: fonts.keys().map((key) => key.decodeText()) };
  };

  test('is Arial, whose letters are as wide as those on the screen', async () => {
    const { font } = await fontIn('');
    const widths = JSON.parse(font.lookup(PDFName.of('Widths'))!.toString().replaceAll(/ +(?=\d)/g, ',').replace('[,', '[')) as number[];
    expect(font.lookup(PDFName.of('BaseFont'))).toBe(PDFName.of('ArialMT'));
    expect(widths).toHaveLength(224);
    // As in Arial itself: the space, A, W, i and é.
    expect([' ', 'A', 'W', 'i', 'é'].map((char) => widths[char.charCodeAt(0) - 32])).toEqual([278, 667, 944, 222, 556]);
  });

  test('stands next to the fonts that the form already has, also if its list of them is no list', async () => {
    const own = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    expect((await fontIn(`/DR << /Font << /Helv ${own} >> >>`)).names).toEqual(['Helv', expect.any(String)]);
    for (const odd of ['/DR 5', '/DR << /Font [] >>']) expect((await fontIn(odd)).names).toHaveLength(1);
    // One of this name may be from another program, for fields that are not touched here.
    const { name } = await fontIn('');
    expect((await fontIn(`/DR << /Font << /${name} ${own} >> >>`)).font.lookup(PDFName.of('BaseFont'))).toBe(PDFName.of('Helvetica'));
  });
});

test('a choice is saved also if its label has a character that no font here can draw', async () => {
  const [filled] = await fill([[`/FT /Ch /Ff 131072 /Opt [[(a) (Room \\001)] [(b) <FEFF0052006F006F006D0020D83DDE00>]] ${style(12)}`, 100, 20]], () => ['b']);
  expect(textOf(filled!).join('')).toMatch(/^Room/);
});

test('a list shows what is chosen in it, also far down', async () => {
  const options = Array.from({ length: 40 }, (_, index) => `(option ${index})`).join(' ');
  const [first, last] = await fill([[`/FT /Ch /Opt [${options}] ${style(10)}`, 100, 50], [`/FT /Ch /Opt [${options}] ${style(10)}`, 100, 50]], ({ field }) => [field === '0' ? 'option 1' : 'option 33']);
  const visible = ({ rows }: Filled) => rows.filter(({ baseline }) => baseline > 5 && baseline < 48).map(({ text }) => text);
  expect(visible(first!).slice(0, 4)).toEqual(['option 0', 'option 1', 'option 2', 'option 3']);
  expect(visible(last!)).toContain('option 33');
});
