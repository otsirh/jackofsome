/**
 * The check reads a page with a gap wherever a box is, and the button that covers what was found has to read it like that
 * too. "482 113 482" is one number, but once the first 482 is covered, the last one is a number of its own.
 */
import { PDFDocument, PDFName, PDFString, type PDFContext, type PDFPage } from '@cantoo/pdf-lib';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import type { Box } from '../src/boxes.ts';
import { check } from '../src/engine/check.ts';
import { shownOf, textOf } from '../src/engine/hidden.ts';
import { loadOriginal, redact, type Picture } from '../src/engine/redact.ts';
import { placesOf, read } from '../src/engine/same.ts';
import { coverLeftovers } from '../src/save.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT, SIZE, LEFT, TOP, LINE] = [600, 400, 10, 20, 40, 20];
/** In the font of these pages every letter is as wide as the font is large. A space is narrower, as in print. */
const SPACE = 3;
/** And in a table, this is where the next cell begins. */
const CELL = 150;

// ------------------------------------------------------------------ the pages

type Dict = NonNullable<Parameters<PDFContext['stream']>[1]>;
const hex = (text: string) => Buffer.from(text, 'utf16le').swap16().toString('hex');
/** A font for every writing there is: its codes are the letters themselves. */
function anyLetter(context: PDFContext): Dict {
  const shapes = {
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Any', DW: 1000, W: [32, [SPACE * 100]],
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
  };
  return { Type: 'Font', Subtype: 'Type0', BaseFont: 'Any', Encoding: 'Identity-H', ToUnicode: 'Identity-H', DescendantFonts: [context.register(context.obj(shapes))] };
}
/** Arabic is drawn from the left like any other line, so its last letter comes first. */
const isFromTheRight = (text: string) => /\p{sc=Arab}/u.test(text);
function write(doc: PDFDocument, ...lines: string[]): PDFPage {
  const { context } = doc;
  const page = doc.addPage([WIDTH, HEIGHT]);
  page.node.set(n('Resources'), context.obj({ Font: { F1: anyLetter(context) } }));
  const content = lines.flatMap((line, index) => (isFromTheRight(line) ? [...line].reverse().join('') : line).split('\t').map((cell, at, cells) =>
    `BT /F1 ${SIZE} Tf ${LEFT + widthOf(cells.slice(0, at).map((other) => `${other}\t`).join(''))} ${HEIGHT - TOP - index * LINE} Td <${hex(cell)}> Tj ET`));
  page.node.set(n('Contents'), context.register(context.stream(content.join('\n'))));
  return page;
}
const annotate = (page: PDFPage, annotation: Record<string, unknown>) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', ...annotation } as Dict)));
const field = (page: PDFPage, value: string, left: number) =>
  annotate(page, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of(`field ${left}`), V: PDFString.of(value), Rect: [left, 100, left + 40, 120] });

const widthOf = (text: string) => [...text].reduce((sum, letter) => (letter === '\t' ? Math.ceil((sum + 1) / CELL) * CELL : sum + (letter === ' ' ? SPACE : SIZE)), 0);
/** The box that a person puts over some letters of a line: from one on, and before another. */
const over = (page: number, line: number, text: string, from = 0, to = text.length): Box => ({
  id: `by hand ${page} ${line} ${from}`, page, x: LEFT + widthOf(isFromTheRight(text) ? text.slice(to) : text.slice(0, from)), y: TOP + line * LINE - SIZE,
  width: widthOf(text.slice(from, to)), height: SIZE * 1.3,
});

/** A file with this page. What is in brackets there has a box over it. */
async function contract(text: string) {
  const boxes: Box[] = [];
  const lines = text.split('\n').map((line, index) => {
    const parts = line.split(/[[\]]/);
    const plain = parts.join('');
    // Every other part was in brackets.
    for (let part = 1; part < parts.length; part += 2) {
      const from = parts.slice(0, part).join('').length;
      boxes.push(over(0, index, plain, from, from + parts[part]!.length));
    }
    return plain;
  });
  const doc = await PDFDocument.create();
  write(doc, ...lines);
  return { source: await doc.save(), boxes };
}

// ------------------------------------------------------------------- the tool

const open = (bytes: Uint8Array): Promise<PDFDocumentProxy> => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
const opener = async (bytes: Uint8Array) => ({ doc: await open(bytes), close: () => {} });
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const picture: Picture = { width: WIDTH, height: HEIGHT, parts: [{ x: 0, y: 0, width: WIDTH, height: HEIGHT, bytes: JPEG }] };

/** Makes the new file and looks there for what was under the boxes, or for some other texts. */
async function run(source: Uint8Array, boxes: Box[], others?: string[]) {
  const original = await open(source);
  const shown = new Map<number, string>();
  const texts: string[] = [];
  for (const index of new Set(boxes.map(({ page }) => page))) {
    const text = await textOf(await original.getPage(index + 1), boxes.filter(({ page }) => page === index));
    texts.push(...text.hidden, ...text.besides);
    shown.set(index, text.shown);
  }
  const pages = await Promise.all(Array.from({ length: original.numPages }, async (_, index) => (await original.getPage(index + 1)).ref));
  const bytes = await redact(await loadOriginal({ bytes: source, password: null, pages }), new Map(Array.from(shown.keys(), (index) => [index, picture])));
  const { leftovers } = await check(bytes, await open(bytes), others ?? texts, shown, opener);
  return { leftovers, shown: [...shown.values()].join('\n').replace(/\v/g, '').replace(/[\s\0]+/g, ' ').trim() };
}
/** Presses the button. `missingFrom` then says which boxes a list of them lacks. */
const press = async (source: Uint8Array, boxes: Box[], leftovers: Awaited<ReturnType<typeof run>>['leftovers']) =>
  coverLeftovers({ doc: await open(source) }, leftovers, boxes, () => {});

// ------------------------------------------------------------------- the texts

test.each<[text: string, texts: string[], rest: string]>([
  ['Code [482] 482 end', ['482'], 'Code end'],
  ['Code 482 [482] end', ['482'], 'Code end'],
  ['14 [482] 482', ['482'], '14'],
  ['[482].482', ['482'], '.'],
  ['482-[482]-482', ['482'], '- -'],
  ['[482]/482/482', ['482'], '/ /'],
  ['[4821] 4821 4821', ['4821'], ''],
  ['EGN 850101 [1234], or 850101 1234', ['1234'], 'EGN 850101 , or 850101'],
  // Of three, the other two are a number again, and it says the same twice.
  ['[482] 482 482', ['482'], ''],
  ['482 482 [482]', ['482'], ''],
  // All of the number is looked for as well, however it is written.
  ['[482] 482, 482482', ['482', '482 482'], ','],
  // What is left of a number is not that number any more.
  ['[482] 113 482', ['482'], '113'],
  ['1 482 [113], and the [482]', ['482'], '1 , and the'],
  ['[482] 482 113, but 14 482 113', ['482'], '113, but 14 482 113'],
  // A part of a date, of the time or of a phone.
  ['12.[12].2026', ['12'], '. .2026'],
  ['[12].12.2026, not 12.05.2026', ['12'], '. .2026, not 12.05.2026'],
  ['2026-[12]-12', ['12'], '2026- -'],
  ['at [12]:12', ['12'], 'at :'],
  ['+359 [482] 482', ['482'], '+359'],
  ['0888 12 [12] 34 12', ['12'], '0888 34'],
  // This 900 is a number of its own only once the text before it is covered.
  ['[482 113] and [900]\n482 113 900\n900', ['482 113', '900'], 'and'],
  // Set apart, and a part of a word.
  ['4 8 2 [4 8 2]', ['482'], ''],
  ['[И в о] И в о', ['Иво'], ''],
  ['[иво]иво', ['иво'], ''],
  ['[Иво] Иво', ['Иво'], ''],
  ['[علي] علي', ['علي'], ''],
  ['[王伟]王伟先生', ['王伟'], '先生'],
  ['[สมชาย] สมชาย', ['สมชาย'], ''],
  ['[Мария Петрова] с Мария\nПетрова от', ['Мария Петрова'], 'с от'],
  // At the end of a line a word is divided, or it has a hyphen of its own there. No other sign says which.
  ['[Анна Александропулос], Анна Александро-\nпулос.', ['Анна Александропулос'], ', .'],
  ['[Александропулос], Александро\u2010\nпулос, Александро\u00ad\nпулос, Александро¬\nпулос.', ['Александропулос'], ', , , .'],
  ['[Анна-Мария], Анна-\nМария, Анна-\n-Мария.', ['Анна-Мария'], ', , .'],
  ['[12345678], 1234-\n5678 and 1234-5678.', ['12345678'], ', and .'],
  ['[0888-123-456], 0888-\n123-456 or 0888 123 456.', ['0888-123-456'], ', or .'],
  // Here it is the covered one that is divided, and the box may be over a part of it only.
  ['[Анна Алек-]\n[сандропулос], Александропулос.', ['сандропулос', 'Александропулос'], ', .'],
  ['[Алек-]\n[сандро-]\n[пулос], Александропулос.', ['Алек', 'сандро', 'пулос', 'Александропулос'], ', .'],
  ['[Анна Ма-]\n[рия], Анна Мария, Мария.', ['Анна Ма', 'Анна Мария', 'Мария'], ', , .'],
  ['[Ма-]\n[рия], Мария.', ['Мария'], ', .'],
  ['Ма-\n[рия] Иванова, Мария.', ['Мария'], 'Иванова, .'],
  ['г-жа [Ма]\u2010\nрия Иванова, Мария.', ['Мария'], 'г-жа Иванова, .'],
  ['[Анна-]\n[Мария], Анна Мария.', ['Анна', 'Мария', 'Анна-Мария'], ', .'],
  ['[12-]\n[34], 1234.', ['12-34'], ', .'],
  ['г-жа [М]а-\nрия Иванова, Мария.', ['Мария'], 'г-жа Иванова, .'],
  // In writing without spaces a line ends anywhere, and no sign says that a name goes on.
  ['[王伟], 王\n伟先生', ['王伟'], ', 先生'],
  ['[王]\n[伟], 王伟先生', ['王伟'], ', 先生'],
  ['[김]\n[철수], 김철수의', ['철수', '김철수'], ', 의'],
  // But numbers one under another are not one.
  ['[12]\n[34], 1234.', [], ', 1234.'],
])('what was found beside a box, the button covers, and only that: %j', async (text, texts, rest) => {
  const { source, boxes } = await contract(text);
  const { leftovers } = await run(source, boxes);
  expect(leftovers).toEqual(texts.map((text) => ({ text, pages: [0] })));
  const { missingFrom } = await press(source, boxes, leftovers);
  expect(await run(source, [...boxes, ...missingFrom(boxes)])).toEqual({ leftovers: [], shown: rest });
});

// Each line goes right across the table, or across both columns of a text. Such a page is read by lines, and then by columns.
test.each([
  ['[Мария Петрова]\nМария\t12.05\nПетрова\t19.40', ['Мария Петрова'], '12.05 19.40', '12.05 19.40'],
  ['[Александропулос]\nАлександро-\tедно\nпулос,\tдве', ['Александропулос'], 'едно , две', ', едно две'],
  ['Ма-\t1\n[рия]\t2\nг-жа Мария\t3', ['Мария'], '1 2 г-жа 3', 'г-жа 1 2 3'],
  ['[王]\t1\n[伟]\t2\n王伟先生\t3', ['王伟'], '1 2 先生 3', '先生 1 2 3'],
])('what goes on in the next line of the same column is found, and the button covers all of it: %j', async (text, texts, byLines, byColumns) => {
  const { source, boxes } = await contract(text);
  const { leftovers } = await run(source, boxes);
  expect(leftovers).toEqual(texts.map((text) => ({ text, pages: [0] })));
  const { missingFrom } = await press(source, boxes, leftovers);
  expect(await run(source, [...boxes, ...missingFrom(boxes)])).toEqual({ leftovers: [], shown: `${byLines} ${byColumns}` });
});

test.each([
  '[482] and 14 482 113', '[482] 14 482 113', 'No [12]/05.12.2026', '[12].05.2026', '[482]482482', '[Иво] и живота',
  // A word of a text that is covered over several lines is not looked for by itself, whether it is divided or not.
  '[съгласно дого-]\n[вор от днес] е договор',
])('what is only a part of another word or number is not the same, also beside a box: %j', async (text) => {
  const { source, boxes } = await contract(text);
  expect((await run(source, boxes)).leftovers).toEqual([]);
});

test('a name that goes on from one field to the next is found and covered, and so is a note', async () => {
  const doc = await PDFDocument.create();
  const page = write(doc, 'EGN 482 482');
  field(page, 'Maria', 20);
  field(page, 'Petrova', 70);
  field(page, '482', 120);
  annotate(write(doc), { Subtype: 'Text', Contents: PDFString.of('Ask Maria Petrova, 482'), Rect: [20, 100, 40, 120] });
  write(doc, 'Maria Petrova');
  const source = await doc.save({ updateFieldAppearances: false });

  const boxes = [over(0, 0, 'EGN 482 482', 4, 7), over(2, 0, 'Maria Petrova')];
  const { leftovers } = await run(source, boxes);
  expect(leftovers).toEqual([{ text: '482', pages: [0, 1] }, { text: 'Maria Petrova', pages: [0, 1] }]);
  const { missingFrom } = await press(source, boxes, leftovers);
  const missing = missingFrom(boxes);
  // The two fields with the name are side by side.
  expect(missing.map(({ page, says }) => `${page} ${says}`).sort()).toEqual(['0 482', '0 482', '0 Maria Petrova', '1 Maria Petrova']);
  expect(await run(source, [...boxes, ...missing])).toEqual({ leftovers: [], shown: 'EGN' });
});

test('a line drawn across a field hides nothing of it, so the button covers it', async () => {
  const doc = await PDFDocument.create();
  field(write(doc, 'Code 482'), '482', 20);
  const source = await doc.save({ updateFieldAppearances: false });
  // The field is from 280 to 300 on the page, and the line goes over the middle of it.
  const boxes = [over(0, 0, 'Code 482', 5), { id: 'line', page: 0, x: 10, y: 289.5, width: 100, height: 1 }];
  const { leftovers } = await run(source, boxes);
  expect(leftovers).toEqual([{ text: '482', pages: [0] }]);
  const { missingFrom } = await press(source, boxes, leftovers);
  expect(await run(source, [...boxes, ...missingFrom(boxes)])).toEqual({ leftovers: [], shown: 'Code' });
});

test('for a text that a broken file puts nowhere there is no box, and the tool can say that none was added', async () => {
  const doc = await PDFDocument.create();
  const { node } = write(doc, 'Code 482 end');
  // Made larger until there is no number for it, and then flat.
  const huge = `1${'0'.repeat(200)}`;
  const nowhere = doc.context.stream(`${`${huge} 0 0 ${huge} 0 0 cm `.repeat(2)} 0 0 0 0 0 0 cm BT /F1 10 Tf <${hex('482')}> Tj ET`);
  node.set(n('Contents'), doc.context.obj([node.get(n('Contents'))!, doc.context.register(nowhere)]));
  const source = await doc.save();
  const boxes = [over(0, 0, 'Code 482 end', 5, 8)];
  const { leftovers } = await run(source, boxes);
  expect(leftovers).toEqual([{ text: '482', pages: [0] }]);
  expect((await press(source, boxes, leftovers)).missingFrom(boxes)).toEqual([]);
});

test('a sheet of figures that reads as one endless number does not make the tool slow', () => {
  const text = '482 113 '.repeat(6000);
  const parts = Array.from(text, (letter, x) => {
    const rect = { x, y: 0, width: 1, height: 1 };
    return { text: letter, rect, room: rect, isNote: false, isShown: true };
  });
  const start = performance.now();
  const shown = shownOf({ parts, said: read(text), from: [...parts.keys()] }, [{ x: 0, y: 0, width: 3, height: 1 }]);
  expect(performance.now() - start).toBeLessThan(1000);
  expect(placesOf(read(shown.join('')), '482')).toHaveLength(5999);
});

/** Numbers as if by chance, the same ones every time. */
function chance(seed: number) {
  return (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * below);
  };
}

test('whatever the check finds, the button covers, also once some of its boxes are gone again', async () => {
  const WORDS = ['482', '482', '113', '12', '12', '5', '2026', '0888', '4 8 2', 'Иво', 'иво', 'И в о', 'Мария', 'Петрова', 'и', '王伟', '先生', 'สมชาย'];
  const BETWEEN = [' ', ' ', ' ', ' ', '.', '/', '-', ':', ', ', ''];
  const left: string[] = [];
  let added = 0;
  for (const seed of [1, 2]) {
    const below = chance(seed);
    const any = <T>(list: T[]) => list[below(list.length)]!;
    const pages = Array.from({ length: 5 }, () => Array.from({ length: 15 }, () => Array.from({ length: 6 }, () => any(WORDS) + any(BETWEEN)).join('')));
    const doc = await PDFDocument.create();
    for (const lines of pages) write(doc, ...lines);
    const source = await doc.save();
    // Over a few letters of some lines, wherever these begin and end. The first page has none.
    let boxes = pages.slice(1).flatMap((lines, index) => lines.flatMap((line, at) => {
      const from = below(line.length);
      return below(3) ? [] : [over(index + 1, at, line, from, Math.min(line.length, from + 2 + below(6)))];
    }));
    for (const turn of [1, 2, 3]) {
      const { leftovers } = await run(source, boxes);
      const missing = (await press(source, boxes, leftovers)).missingFrom(boxes);
      // Not for any other text: that may be a number of its own only by now, and is for the next check to find.
      const again = await run(source, [...boxes, ...missing], leftovers.map(({ text }) => text));
      if (again.leftovers.length > 0) left.push(JSON.stringify({ seed, turn, left: again.leftovers, shown: again.shown }));
      added += missing.length;
      boxes = [...boxes, ...missing].filter(() => below(3) > 0);
    }
  }
  expect(left).toEqual([]);
  expect(added).toBeGreaterThan(300);
});
