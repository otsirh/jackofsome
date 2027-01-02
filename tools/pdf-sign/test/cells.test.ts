import { PDFDocument, PDFName, PDFObjectParser } from '@cantoo/pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { inCells, keepInCells } from '../src/engine/cells.ts';
import { exportPdf } from '../src/engine/export.ts';
import { lettersIn } from '../src/engine/letters.ts';
import { readPage } from '../src/engine/read.ts';
import type { Widget } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

/** A field that has a cell for each letter: so many of them, each so wide, and what else the file says of it. */
interface Comb { cells?: number; cell?: number; height?: number; says?: string }

/** A letter of the finished file: the characters it stands for, the cell it is in, where it begins and ends in there, and its size. */
interface Letter { text: string; cell: number; left: number; right: number; size: number }

/** Fills in a field with cells, and tells what the file shows in it, from left to right, and what it holds. */
async function fill(text: string, { cells = 10, cell = 30, height = 24, says = '' }: Comb = {}): Promise<{ letters: Letter[]; value: unknown }> {
  const made = await PDFDocument.create();
  const { context } = made;
  const field = `/Type /Annot /Subtype /Widget /FT /Tx /Ff ${1 << 24} /T (number) /F 4 /MaxLen ${cells} /Rect [0 0 ${cells * cell} ${height}] /DA (/Helv 12 Tf 0 g)`;
  const ref = context.register(PDFObjectParser.forBytes(new TextEncoder().encode(`<< ${field} ${says} >>`), context).parseObject());
  made.addPage([cells * cell, height]).node.set(PDFName.of('Annots'), context.obj([ref]));
  made.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [ref] }));
  const bytes = await made.save({ updateFieldAppearances: false });
  const pageOf = async (data: Uint8Array) => (await getDocument({ data: data.slice(), verbosity: 0 }).promise).getPage(1);
  const widgets: Widget[] = [];
  const pages = [await readPage(await pageOf(bytes), 0, widgets, {})];
  const saved = await pageOf(await exportPdf({ bytes, password: null, pages, widgets, changes: { number: text }, items: [], loadFont, lang: 'en' }));

  const letters: Letter[] = [];
  const { fnArray, argsArray } = await saved.getOperatorList();
  let size = 0;
  for (const [index, command] of fnArray.entries()) {
    if (command === OPS.setFont) size = argsArray[index][1];
    // Each letter is put in its place.
    if (command === OPS.setTextMatrix) letters.push({ text: '', cell: 0, left: argsArray[index][0][4], right: argsArray[index][0][4], size });
    if (command !== OPS.showText) continue;
    const letter = letters.at(-1)!;
    for (const shape of argsArray[index][0] as ({ unicode: string; width: number } | number)[]) {
      if (typeof shape !== 'number') letter.text += shape.unicode;
      letter.right += ((typeof shape === 'number' ? -shape : shape.width) * size) / 1000;
    }
    letter.size = size;
  }
  for (const letter of letters) {
    const before = Math.floor((letter.left + letter.right) / 2 / cell);
    Object.assign(letter, { cell: before + 1, left: letter.left - before * cell, right: letter.right - before * cell });
  }
  return { letters, value: (await saved.getAnnotations())[0].fieldValue };
}

/** A text with a line between its letters, as people count them, and the cells that they should stand in. */
const inParts = (text: string) => text.normalize('NFD');

test.each<[string, string, number[]?]>([
  ['Bulgarian', 'Н|и|к|о|л|а|й'],
  ['Bulgarian with its marks by themselves', inParts('Н|и|к|о|л|а|й')],
  ['German with its marks by themselves', inParts('M|ü|l|l|e|r')],
  ['Vietnamese with its marks by themselves', inParts('N|g|u|y|ễ|n')],
  ['Greek with its marks by themselves', inParts('Ά|ν|ν|α')],
  ['Hebrew', 'ש|ל|ו|ם', [4, 3, 2, 1]],
  ['Hebrew with its vowels', 'שָׁ|ל|וֹ|ם', [4, 3, 2, 1]],
  ['Arabic', 'م|ح|م|د| |ع|ل|ي', [8, 7, 6, 5, 4, 3, 2, 1]],
  ['Arabic with its vowels', 'مُ|حَ|مَّ|دٌ', [4, 3, 2, 1]],
  ['Persian', 'م|ی\u200c|خ|و|ا|ه|م', [7, 6, 5, 4, 3, 2, 1]],
  ['Hindi', 'न|म|स्ते| |हि|न्दी'],
  ['Hindi with letters that are kept apart', 'क्\u200c|ष| |क्ष'],
  ['Bengali', 'র|বী|ন্দ্র| |স্ত্রী'],
  ['Punjabi', 'ਸ੍ਰੀ| |ਗੁ|ਰੂ'],
  ['Gujarati', 'શ્રી|મ|તી'],
  ['Tamil', 'ல|க்ஷ்|மி| |நி|க|ழ்|ச்|சி'],
  ['Telugu', 'స్త్రీ| |ల|క్ష్మి'],
  ['Kannada', 'ಲ|ಕ್ಷ್ಮಿ| |ಅ|ಕ್ಕ'],
  ['Malayalam', 'അ|മ്മ| |ല|ക്ഷ്മി'],
  ['Sinhala', 'ශ්\u200dරී| |ලං|කා'],
  ['Thai', 'น้ำ|ใ|ส| |เ|ก้|า'],
  ['Lao', 'ນ້ຳ|ໃ|ຈ'],
  ['Khmer', 'ខ្មែ|រ| |ស្ត្រី'],
  ['Georgian', 'ნ|ი|ნ|ო'],
  ['Armenian', 'Ա|ն|ի'],
  ['Ethiopic', 'ሰ|ላ|ም'],
  ['Chinese', '王|小|明'],
  ['Japanese with its marks by themselves', inParts('が|ぎ|ぐ')],
  ['Korean in parts', inParts('한|글')],
  ['signs', '✔|☑|№| |§'],
  // A line goes by the order in which it is read.
  ['a number after a name in Hebrew', 'ש|ל|ו|ם| |1|2|3', [8, 7, 6, 5, 4, 1, 2, 3]],
  ['a name in Hebrew after one in Bulgarian', 'И|в|а|н| |ש|ל|ו|ם', [1, 2, 3, 4, 5, 9, 8, 7, 6]],
])('each letter has a cell of its own, with all that is on it: %s', async (_, written, cells) => {
  const expected = written.split('|');
  const { letters, value } = await fill(expected.join(''));
  const placed = expected.map((text, index) => ({ text, cell: cells?.[index] ?? index + 1 })).sort((one, other) => one.cell - other.cell);
  // Signs are drawn one by one, in an order of their own, and what joins letters or keeps them apart is nothing to draw.
  const plain = (all: { text: string; cell: number }[]) =>
    all.map(({ text, cell }) => `${cell}: ${[...text.normalize('NFKD').replace(/[\u200c\u200d]/g, '')].sort().join('')}`);
  expect(plain(letters)).toEqual(plain(placed));
  for (const { left, right } of letters) expect(Math.abs(left - (30 - right)), 'How far a letter is from the middle of its cell').toBeLessThan(0.1);
  // The form holds the text as it was typed.
  expect(value).toBe(expected.join(''));
});

test('a bracket is turned around where the line is read from the right', async () => {
  const { letters, value } = await fill('(של)');
  expect(letters.map(({ text, cell }) => [cell, text])).toEqual([[1, '('], [2, 'ל'], [3, 'ש'], [4, ')']]);
  expect(value).toBe('(של)');
});

describe('the letters of a field with cells', () => {
  test.each([['', 1], ['/Q 0', 1], ['/Q 1', 3], ['/Q 2', 6]])('begin in the cell that the form asks for: %s', async (says, first) => {
    for (const text of ['12345', 'שלום1']) {
      expect((await fill(text, { says })).letters.map(({ cell }) => cell)).toEqual([0, 1, 2, 3, 4].map((index) => first + index));
    }
  });

  test('are as many as there are cells, however many characters it takes to write them', async () => {
    const shown = async (text: string, cells: number) => (await fill(text, { cells })).letters.map((letter) => letter.text.normalize('NFC'));
    expect(await shown('नमस्ते', 3)).toEqual(['न', 'म', 'स्ते']);
    expect(await shown(inParts('Николай'), 7)).toEqual([...'Николай']);
    expect(await shown('ABCDEF', 4)).toEqual([...'ABCD']);
    // The first ones, and those are on the right.
    expect(await shown('שלום', 3)).toEqual(['ו', 'ל', 'ש']);
  });

  test('stand in the middle of their cells, however thick the frame is', async () => {
    for (const { left, right } of (await fill('0123456789', { says: '/MK << /BC [0 0 0.8] >> /BS << /W 2 /S /B >>' })).letters) expect(left).toBeCloseTo(30 - right);
  });

  test('are no wider than their cells, and no smaller for it than can be read', async () => {
    const text = 'WЩЖM';
    const { letters } = await fill(text, { cells: 4, cell: 8 });
    expect(letters.map((letter) => letter.text)).toEqual([...text]);
    for (const { left, right } of letters) expect([left > -0.01, right < 8.01]).toEqual([true, true]);
    expect((await fill('1234', { cells: 4, cell: 8 })).letters[0]!.size).toBeCloseTo(12);
    expect((await fill(text, { cells: 4, cell: 3 })).letters[0]!.size).toBeCloseTo(5);
  });
});

describe('what is written into a field with cells', () => {
  /** What is in a field with three cells once this has been written where the line is. */
  const write = (known: string, text: string) => {
    const [before, after] = known.split('|') as [string, string];
    return keepInCells(3, before + text + after, before.length + text.length, before + after).join('|');
  };

  test.each([
    ['a letter that has a cell', 'Ив|', 'а', 'Ива|'],
    ['a letter more than there are cells', 'Ива|', 'н', 'Ива|'],
    ['a letter in the middle of a full field, where none is pushed out', 'И|ва', 'н', 'И|ва'],
    ['a longer text, of which the first letters have cells', 'И|а', 'ванов', 'Ив|а'],
    ['a letter in two characters', inParts('Йй|'), inParts('й'), inParts('Ййй|')],
    ['a mark on the last letter of a full field', 'Ййи|', '\u0306', 'Ййи\u0306|'],
    ['the sign that joins the next letter to the last one', 'नमस|', '्', 'नमस्|'],
    ['and the letter that is joined', 'नमस्|', 'ते', 'नमस्ते|'],
    ['a picture of several', 'аб|', '👨‍👩‍👦👍🏽', 'аб👨‍👩‍👦|'],
  ])('is as much as there is room for: %s', (_, known, text, kept) => {
    expect(write(known, text)).toBe(kept);
  });

  test('takes nothing away from a text that was longer than its field before', () => {
    expect(write('Иван|ов', 'а')).toBe('Иван|ов');
    // The third letter was selected, and two are written in its place.
    expect(keepInCells(3, 'Ивбгнов', 4, 'Иванов')).toEqual(['Ивб', 'нов']);
    // And here it was taken out.
    expect(keepInCells(3, 'Ивнов', 2, 'Иванов')).toEqual(['Ив', 'нов']);
  });

  test('is cut at its end if a program has put it there, wherever it leaves the cursor', () => {
    for (const cursor of [0, 2, 6]) expect(keepInCells(3, 'Иванов', cursor, '')).toEqual(['Ива', '']);
  });

  // In Safari it is, when a text is dragged into the field.
  test('is cut where it came in, if the cursor is still where it was before', () => {
    for (const cursor of [0, 1, 2]) expect(keepInCells(3, 'новИв', cursor, 'Ив')).toEqual(['н', 'Ив']);
  });

  test('is cut at its end if all that was there before is replaced', () => {
    expect(keepInCells(3, 'новИв', 5, 'Ив')).toEqual(['нов', '']);
  });
});

// A file can hold anything, and so can a text that somebody copies. An expression without a bound took the square of the length
// where there was no letter, which is hours, and failed where a letter of some millions had no end.
test.each<[string, (length: number) => string, number]>([
  ['with nothing in it but joiners', (length) => '\u200d'.repeat(length), 0],
  ['with joiners and then a letter', (length) => `${'\u200d'.repeat(length)}a`, 1],
  ['with a letter, and marks on it', (length) => `a${'\u0301'.repeat(length)}`, 1],
  ['with letters that are all joined', (length) => `क${'्क'.repeat(length / 2)}`, 1],
  ['with as many letters', (length) => 'א1'.repeat(length / 2), Infinity],
])('a text of millions of characters is put into cells in a moment, and nothing of it is lost: %s', (_, make, most) => {
  const [longest, text] = [make(6e6), make(1e6)];
  const count = Math.min(most, text.length);
  const start = performance.now();
  const letters = lettersIn(longest);
  expect(letters.length).toBe(Math.min(most, longest.length));
  expect(letters.join('') === (count ? longest : '')).toBe(true);
  for (const cells of [10, 1e6]) expect(inCells(text, cells, 0).length).toBe(Math.min(cells, count));
  for (const known of ['', text]) expect(keepInCells(10, text, text.length, known).join('').length).toBe(count > 10 && !known ? 10 : text.length);
  expect(performance.now() - start).toBeLessThan(5_000);
});
