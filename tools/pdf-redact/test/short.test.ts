/**
 * Texts of two or three letters. Most names in Chinese, Japanese and Korean are that short, and in any language some
 * are, as are many codes. They also turn up by chance inside other words, which must not raise an alarm.
 */
import { PDFDocument, PDFName, PDFRawStream, PDFString, type PDFContext, type PDFPage } from '@cantoo/pdf-lib';
import { LangContext } from '@jackofsome/kit';
import { getDocument, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { createElement } from 'react';
import { prerender } from 'react-dom/static';
import { describe, expect, test } from 'vitest';
import type { Cover, Rect } from '../src/boxes.ts';
import { check, named, sought, type Leftover } from '../src/engine/check.ts';
import { textOf, tidy } from '../src/engine/hidden.ts';
import { loadOriginal, redact, type Picture } from '../src/engine/redact.ts';
import { repeatsOn, uncovered } from '../src/engine/repeats.ts';
import { isSought, read, says } from '../src/engine/same.ts';
import type { Closed } from '../src/engine/unseen.ts';
import en from '../src/locales/en.ts';
import { Outcome } from '../src/Outcome.tsx';
import { download } from './download.ts';

const n = PDFName.of;
const [WIDTH, HEIGHT, SIZE, LEFT, TOP, LINE] = [500, 800, 10, 20, 40, 20];
/** In the font of these pages every letter is as wide as the font is large. A space is narrower, as in print. */
const SPACE = 3;

// ------------------------------------------------------------------ the pages

type Dict = NonNullable<Parameters<PDFContext['stream']>[1]>;
const hex = (text: string) => Array.from({ length: text.length }, (_, index) => text.charCodeAt(index).toString(16).padStart(4, '0')).join('');

/** A line drawn in one go. */
const whole = (text: string) => `<${hex(text)}> Tj`;
/** The same line, every letter of it an item of its own. */
const byLetter = (text: string) => [...text].map((letter) => `/Span BMC ${whole(letter)} EMC`).join(' ');
/** A letter in each box of a form, and an empty box for a space. */
const inBoxes = (text: string) => [...text].map((letter) => (letter === ' ' ? '' : whole(letter)) + ' 18 0 Td').join(' ');
/** From right to left, as the letters of Arabic and Hebrew are drawn one at a time. */
const fromTheRight = (text: string) => `${SIZE * text.length} 0 Td ${[...text].map((letter) => `${whole(letter)} ${-SIZE} 0 Td`).join(' ')}`;
const backwards = (text: string) => [...text].reverse().join('');
/** Arabic and Hebrew the way they are seen, from left to right. In one go they are drawn like that. A number keeps its order. */
const asSeen = (text: string) => (/[\p{sc=Arab}\p{sc=Hebr}]/u.test(text) ? backwards(text).replace(/\p{Nd}+(?:[.,٫]\p{Nd}+)*/gu, backwards) : text);
/** The way Chromium prints them: every letter an item of its own. */
const asPrinted = (text: string) => byLetter(asSeen(text));
/** A small raised number after a text. */
const note = (number: string) => `/F1 6 Tf 4 Ts ${whole(number)} 0 Ts /F1 ${SIZE} Tf`;

/** A font for every writing there is: its codes are the letters themselves. */
function anyLetter(context: PDFContext): Dict {
  const shapes = {
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Any', DW: 1000, W: [32, [SPACE * 100]],
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
  };
  return { Type: 'Font', Subtype: 'Type0', BaseFont: 'Any', Encoding: 'Identity-H', ToUnicode: 'Identity-H', DescendantFonts: [context.register(context.obj(shapes))] };
}
/** A font of its own, as most programs put in a file: the codes a, b, c… are shapes, and only a table tells which letters they are. */
function coded(doc: PDFDocument, ...shapes: string[]): Dict {
  const table = shapes.map((letters, index) => `<${(0x61 + index).toString(16)}> <${hex(letters)}>`);
  const codes = `1 begincodespacerange <00> <ff> endcodespacerange ${table.length} beginbfchar ${table.join(' ')} endbfchar`;
  return { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', ToUnicode: doc.context.register(doc.context.stream(codes)) };
}
/** A new page with these lines from the top, each of them the operators that draw it. */
function write(doc: PDFDocument, ...lines: string[]): PDFPage {
  const { context } = doc;
  const page = doc.addPage([WIDTH, HEIGHT]);
  page.node.set(n('Resources'), context.obj({ Font: { F1: anyLetter(context) } }));
  const content = lines.map((line, index) => `BT /F1 ${SIZE} Tf ${LEFT} ${HEIGHT - TOP - index * LINE} Td ${line} ET`);
  page.node.set(n('Contents'), context.register(context.stream(content.join('\n'))));
  return page;
}
const annotate = (page: PDFPage, annotation: Record<string, unknown>) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', Rect: [20, 20, 120, 40], ...annotation } as Dict)));
/** The way every program writes text outside a page, whatever the language. */
const string = (text: string) => PDFString.of(`\u00fe\u00ff${Array.from({ length: text.length }, (_, index) => String.fromCharCode(text.charCodeAt(index) >> 8, text.charCodeAt(index) & 0xff)).join('')}`.replace(/[\\()]/g, '\\$&'));

async function make(build: (doc: PDFDocument) => void | Promise<void>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await build(doc);
  return doc.save({ updateFieldAppearances: false });
}
const open = (bytes: Uint8Array): Promise<PDFDocumentProxy> => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
const opener = async (bytes: Uint8Array) => ({ doc: await open(bytes), close: () => {} });
/** Boxes for every place where a page says one of these texts and none of `boxes` hides it. */
const repeatsOf = async (page: PDFPageProxy, texts: string[], boxes: Rect[]) => uncovered(await repeatsOn(page, texts), boxes);

// ------------------------------------------------------------------- the tool

/** A box over the line with this number, as wide as a text. */
const over = (line: number, text: string): Rect => ({
  x: LEFT, y: TOP + line * LINE - SIZE, width: [...text].reduce((sum, letter) => sum + (letter === ' ' ? SPACE : SIZE), 0), height: SIZE * 1.3,
});
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const picture: Picture = { width: WIDTH, height: HEIGHT, parts: [{ x: 0, y: 0, width: WIDTH, height: HEIGHT, bytes: JPEG }] };

/** What the tool does with a file and its boxes: reads what is under them, makes the new file, and checks it. */
async function run(source: Uint8Array, boxes: Map<number, Cover[]>) {
  const original = await open(source);
  const hidden: string[] = [];
  const texts: string[] = [];
  const shown = new Map<number, string>();
  for (const [index, rects] of boxes) {
    const text = await textOf(await original.getPage(index + 1), rects);
    hidden.push(...text.hidden);
    texts.push(...text.hidden, ...text.besides);
    shown.set(index, text.shown);
  }
  const pages = await Promise.all(Array.from({ length: original.numPages }, async (_, index) => (await original.getPage(index + 1)).ref));
  const bytes = await redact(await loadOriginal({ bytes: source, password: null, pages }), new Map(Array.from(boxes.keys(), (index) => [index, picture])));
  const result = await open(bytes);
  return { hidden, bytes, result, ...await check(bytes, result, texts, shown, opener) };
}
/** What the check finds of these texts in a file without any boxes. */
const left = async (bytes: Uint8Array, ...texts: string[]) => (await check(bytes, await open(bytes), texts, new Map(), opener)).leftovers;
/** A file whose first page has these texts, each on its own line and under its own box, with other pages after it. */
async function covering(texts: string[], build: (doc: PDFDocument) => void) {
  const source = await make((doc) => {
    write(doc, ...texts.map((text) => whole(asSeen(text))));
    build(doc);
  });
  return { source, boxes: new Map<number, Cover[]>([[0, texts.map((text, line) => over(line, text))]]) };
}
/** What the button does: on every page that was named, boxes over all that was found. */
async function coverThere(source: Uint8Array, boxes: Map<number, Cover[]>, leftovers: Leftover[]) {
  const original = await open(source);
  const more = new Map(boxes);
  for (const index of new Set(leftovers.flatMap(({ pages }) => pages))) {
    const own = boxes.get(index) ?? [];
    more.set(index, [...own, ...await repeatsOf(await original.getPage(index + 1), leftovers.map(({ text }) => text), own)]);
  }
  return more;
}

// ------------------------------------------------------------------ the rules

/** A text, where it is, and what only looks like it. */
const RULES: [text: string, there: string[], elsewhere: string[]][] = [
  ['Иво', ['при Иво на 3 май', 'ИВО ПЕТРОВ', '„Иво“, 34 г.', 'Иво-Асен', 'И в о П е т р о в', 'с И в о н а 3 м а й', 'И В О П Е Т Р О В', 'П ОД П И С : И ВО П Е Т РО В', 'С\tИ В О\tН А', 'иво@example.com'], ['живота', 'ж и в о т а', 'дивото', 'Ивов', 'и во', 'и в', 'Ив, о', 'и\tв о\tи м я', 'и\tв\tо б щ и н а т а', 'и\t\t\tв\t\t\tо\tб\tщ\tи\tн\tа', 'И\tво']],
  ['Ани', ['на Ани и Ели'], ['Мелани', 'Анита', 'а ни', 'Аний', 'Ани\u0306']],
  ['Ида', ['с Ида'], ['и да', 'Аида', 'видя']],
  ['Ли', ['г-н Ли', 'Л\tИ', 'Г - Н\tЛ И\tН А'], ['Лили', 'л и', 'Ели', 'П О Л И Ц А']],
  ['Zoé', ['chez Zoé.', 'ZOE\u0301'], ['Zoe', 'Zoéline']],
  // In Turkish "I" is the capital of "ı", and that of "i" has a dot.
  ['Ali', ['Ali Bey', 'ALİ BEY'], ['Aliye', 'KALİTE']],
  ['Işı', ['Işı Hanım', 'IŞI HANIM'], ['Işık', 'IŞIK']],
  // Greek capitals mostly go without the accent.
  ['Γιώ', ['Ο Γιώ ήρθε', 'ΓΙΩ', 'Γιω\u0301', 'Γ ΙΏ'], ['Γιώργος', 'ΓΙΩΡΓΟΣ']],
  // A letter with its mark is one, also where it is counted how loosely a line is set.
  ['Číž', ['pan Číž', 'P ODP I S : Č ÍŽ'], ['Čížek', 'ČÍŽKOVÁ']],
  ['482', ['код 482.', '№482', '482лв', 'от 480-482', '482/2026', '482,00 лв.', 'стая 12, 482', '4 8 2', '482 482', '482²', '4\t\t8\t\t2', 'غرفة ٤٨٢', 'كود ٤٨٢٫٠٠', 'कमरा ४८२'], ['14825', '4820', '14 825', '1 482 113', '482 482 113', '0888 482 113', '3.482', '482,50', '1 4 8 2 5', '48 2', '١٤٨٢٥', '٣٫٤٨٢']],
  ['12', ['ап. 12', 'на 12 май', '12-ти', 'Н а 1 2 год и н и', '12:12'], ['112', '125', '12.05.2026', '2026-12-05', '05/12/2026', '10:12', '12,5', 'от 1 2 или 3 лица', '+359 2 987 12 43', '9661 1020 3456 12']],
  ['5А', ['стая 5А', 'стая 5 А'], ['15А', '5Аг', '5']],
  ['王伟', ['客户王伟签字', '客户 王 伟', '王　伟'], ['王小伟', '伟王', '王']],
  ['王小明', ['王小明先生'], ['王明', '小明王']],
  // The second is how Chromium prints it: with the signs that dictionaries go by.
  ['田中', ['担当は田中です', '担当は⽥中です', '田中（東京）'], ['中田', '田 と 中']],
  ['黒田', ['黒田様', '⿊⽥様'], ['黒い田']],
  ['马云', ['客户马云签字', '客户⻢云签字'], ['马上云']],
  ['さき', ['さきさん'], ['さぎ', 'ざき']],
  ['김철수', ['김철수는 고객', '김 철수', '고객김철수님'], ['김철숙', '김철', '박철수']],
  ['이준', ['이준이'], ['이줄', '이 주']],
  ['علي', ['مع علي اليوم', 'وعلي', 'ولعلي', 'عَلِيّ', 'عـلي'], ['عليه', 'تعليم', 'فعلي', 'على']],
  ['أمل', ['مع أمل', 'امل'], ['أملاك', 'كامل']],
  // Arial, Times and Tahoma have the "ه" of other languages for it.
  ['مها', ['مع مها', '\ufee3\ufbad\ufe8e'], ['مهارة', 'فهما']],
  // Also what may stand on the front of a word is no word of its own.
  ['ול', ['ול'], ['ולדן']],
  ['דן', ['עם דן', 'לדן', 'דָּן', 'ה ח ו ז ה ש ל ד ן', 'ל\tד\tן'], ['דנה', 'עדן']],
  ['שרה', ['שרה כהן', 'ש ר ה כ ה ן'], ['שרהל', 'בשורה']],
  ['राम', ['श्री राम से'], ['रामायण', 'आराम', 'रामी']],
  // One letter with its marks is a word there, and a line of them is not one with its letters set apart.
  ['कोमल', ['से कोमल को'], ['से को मल को']],
];

describe('a short text', () => {
  test.each(RULES)('%s is found where it is a word of its own, and only there', (text, there, elsewhere) => {
    expect(there.filter((said) => !says(read(said), text))).toEqual([]);
    expect(elsewhere.filter((said) => says(read(said), text))).toEqual([]);
  });

  test('is one of two or three letters or digits, however many characters it takes', () => {
    expect(['И', '7', '王', '김', '김'.normalize('NFD'), 'й'.normalize('NFD'), 'जी', 'هـ'].filter(isSought)).toEqual([]);
    expect(['Ли', '12', '王伟', '김구', 'А. Б', '5А', 'राम'].filter((text) => !isSought(text))).toEqual([]);
    // The line in the middle of it only draws the word out.
    expect(says(read('مع عليه'), 'عـلي')).toBe(false);
  });

  test('that is searched for can be found, whatever its letters are', () => {
    const never: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
      const letter = String.fromCodePoint(code);
      // Tens of thousands of these are all treated the same.
      if (!/[\p{L}\p{N}]/u.test(letter) || /[\p{Ideo}\p{sc=Hang}]/u.test(letter)) continue;
      const text = tidy(letter + letter);
      if (isSought(text) && !says(read(`на ${text} от`), text)) never.push(text);
    }
    expect(never).toEqual([]);
  });

  test('is told apart from the same letters with a space between other words', () => {
    // Two words of a line that was covered, and not one.
    expect(says(read('г-н Ю Ан от Китай'), 'Ю Ан')).toBe(true);
    expect(says(read('100 юана или юан'), 'Ю Ан')).toBe(false);
    // Letters that were set apart under the box are one word all the same.
    expect(says(read('при Иво'), 'И в о')).toBe(true);
  });

  test('is the same in capitals, and with other signs for the same letters', () => {
    const same = [
      ['Weiß', 'WEISS'], ['Пётр', 'ПЕТР'], ['Παπαδόπουλος', 'ΠΑΠΑΔΟΠΟΥΛΟΣ'], ['Yılmaz', 'YILMAZ'], ['İpek', 'ipek'],
      // The first of each is typed, and the second is what some programs and fonts make of it.
      ["O'Neil", 'O’Neil'], ['Анна-Мария', 'Анна\u2011Мария'], ['Ștefan', 'Ştefan'], ['Đorđe', 'Ðorđe'], ['рак', 'раĸ'], ['Sofia', 'So\uf001a'], ['Raflo', 'Ra\uf002o'],
      ['ليلى', '\ufedf\ufbff\ufee0\ufef0'], ['عبد الله', 'عبد ا\ufdf2'], ['น้ำ', 'น\u0e4d\u0e49\u0e32'],
    ] as const;
    expect(same.filter(([one, other]) => !says(read(`с ${other} на`), one) || !says(read(`с ${one} на`), other))).toEqual([]);
    expect(says(read('мой ред'), 'мои')).toBe(false);
    expect(says(read('schön'), 'schon')).toBe(false);
  });

  test('of four letters is found inside longer words too, as before', () => {
    expect(says(read('на Петрова'), 'Петр')).toBe(true);
    expect(says(read('на П Е Т Р О В А'), 'Петр')).toBe(true);
  });
});

// ------------------------------------------------------------------ the check

describe('the check of the finished file', () => {
  test('finds names and codes of two or three letters, in any writing', async () => {
    const texts = ['Иво', 'рак', '482', '王伟', '王小明', '김철수', '田中', 'علي'];
    const { source, boxes } = await covering(texts, (doc) => {
      write(doc, whole('Лекарят говори с Иво на 3 май.'), whole('Кодът 482 е валиден.'));
      write(doc, whole('客户王伟签字'), whole('김철수는 고객'), whole('担当は田中です'), whole(asSeen('مع علي اليوم')));
      write(doc, whole('Нищо друго: живота, 14825, крака'));
    });
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(texts);
    expect(leftovers).toEqual([
      { text: 'Иво', pages: [1] }, { text: '482', pages: [1] }, { text: '王伟', pages: [2] },
      { text: '김철수', pages: [2] }, { text: '田中', pages: [2] }, { text: 'علي', pages: [2] },
    ]);
  });

  test('knows the letters that Chromium prints as the signs of a dictionary', async () => {
    const names = ['小山', '高明', '马飞', '方方'];
    const { source, boxes } = await covering(['⼩⼭', '⾼明', '⻢⻜', '⽅⽅'], (doc) => {
      write(doc, ...names.map((name) => whole(`与${name}签`)));
    });
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(names);
    expect(sought(hidden).tooShort).toEqual([]);
    expect(leftovers).toEqual(names.map((text) => ({ text, pages: [1] })));
  });

  test('reads letters that are one shape in their order, from the right too', async () => {
    const source = await make((doc) => {
      // Two names that differ only in that order: the first has "لا" as one shape, which pdf.js turns around with the line.
      for (const shapes of [['ح', 'لا', 'ص'], ['ح', 'لا', 'ص'], ['ح', 'ل', 'ا', 'ص'], ['م', 'لا', 'س', 'ل', 'ا']]) {
        const page = write(doc, `(${'abcde'.slice(0, shapes.length)}) Tj`);
        page.node.Resources()!.set(n('Font'), doc.context.obj({ F1: coded(doc, ...shapes) }));
      }
      annotate(write(doc), { Subtype: 'Text', Contents: string('مع صلاح') });
      annotate(write(doc), { Subtype: 'Text', Contents: string('مع صالح') });
    });
    const boxes = new Map<number, Cover[]>([[0, [over(0, 'صلاح')]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['صلاح']);
    expect(leftovers).toEqual([{ text: 'صلاح', pages: [1, 4] }]);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
    expect(await left(source, 'سالم', 'السلام')).toEqual([{ text: 'السلام', pages: [3] }]);
  });

  test('knows that it cannot read every letter', async () => {
    // Chromium prints the joined letters of Hindi like this: "प्रिया" and "श्री". Only their shape is in the text of the page.
    const { source, boxes } = await covering(['\0िया', '\0ी', '\0\0\0', '\x05\x12', '\0 Иво'], (doc) => {
      write(doc, whole('है \0िया'), whole('क\0िया'));
      write(doc, whole('\0\0\0 \0\0\0\0 \x05\x12'), whole('при Иво'));
    });
    const { hidden, leftovers, unreadOn } = await run(source, boxes);
    expect(hidden).toEqual(['�िया', '�ी', '���', '��', '� Иво']);
    expect(sought(hidden)).toEqual({ searched: [], tooShort: [], unread: hidden });
    // In the same font the same word reads the same. But three letters of which none is known could be any.
    expect(leftovers).toEqual([{ text: '�िया', pages: [1] }, { text: 'Иво', pages: [2] }]);
    // There may be more on these pages than was found, also once they are pictures: around the boxes nothing has changed.
    expect(unreadOn).toEqual([1, 2]);
    expect(await run(source, await coverThere(source, boxes, leftovers))).toMatchObject({ leftovers: [], unreadOn: [1, 2] });
  });

  test('does not take a line for a text, which in Arabic may be drawn with a letter', async () => {
    const { source, boxes } = await covering(['ـــــ', 'ـعلي'], (doc) => void write(doc, whole('ـــــ')));
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['علي']);
    expect(leftovers).toEqual([]);
  });

  test('does not take what a box took out of a page for a letter that cannot be read', async () => {
    const source = await make((doc) => void write(doc, whole('Иво'), whole('аИво')));
    // The first letter of the second line is covered. What is left of it is "Иво", but not a word of its own before that box.
    const boxes = new Map<number, Cover[]>([[0, [over(0, 'Иво'), over(1, 'а')]]]);
    const { leftovers } = await run(source, boxes);
    expect(leftovers).toEqual([{ text: 'Иво', pages: [0] }]);
  });

  // Every line of the rules on a page of its own: drawn on it, and in a note.
  test.each(RULES)('and the button agree on every place of %s', async (text, there, elsewhere) => {
    const lines = [...there, ...elsewhere];
    const found = there.map((_, index) => index);
    const drawn = await make((doc) => lines.forEach((line) => void write(doc, ...line.split('\n').map((part) => whole(asSeen(part))))));
    const noted = await make((doc) => lines.forEach((line) => annotate(write(doc), { Subtype: 'Text', Contents: string(line) })));
    for (const bytes of [drawn, noted]) {
      const doc = await open(bytes);
      expect(await left(bytes, text)).toEqual([{ text, pages: found }]);
      const covered = await Promise.all(lines.map(async (_, index) => (await repeatsOf(await doc.getPage(index + 1), [text], [])).length > 0));
      expect(covered.flatMap((is, index) => (is ? [index] : []))).toEqual(found);
    }
  });

  test.each([
    ['in one go', whole],
    ['letter by letter, each an item of its own', byLetter],
    ['with the letters set apart', (text: string) => `2 Tc ${whole(text)} 0 Tc`],
    // So little that pdf.js puts the same single space between the letters and between the words.
    ['with the letters set a little apart', (text: string) => `1.2 Tc ${whole(text)} 0 Tc`],
    ['in the boxes of a form', inBoxes],
  ])('reads what is drawn %s', async (_, draw) => {
    const { source, boxes } = await covering(['Иво', '482'], (doc) => {
      write(doc, draw('живота'), draw('14825'));
      write(doc, draw('Иво Петров'), draw('482'));
      write(doc, draw('Петър Иво'), draw('ИВО'));
    });
    const { leftovers } = await run(source, boxes);
    expect(leftovers).toEqual([{ text: 'Иво', pages: [2, 3] }, { text: '482', pages: [2] }]);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  });

  test('knows a word that a box covers in the boxes of a form', async () => {
    const source = await make((doc) => {
      write(doc, inBoxes('LI'), inBoxes('12'));
      write(doc, whole('Ms Li Na'), whole('на 12 май'));
      write(doc, whole('LILY l i'), whole('112, 1 2'));
    });
    const row = (line: number): Rect => ({ x: LEFT, y: TOP + line * LINE - SIZE, width: 30, height: SIZE * 1.3 });
    const { hidden, leftovers } = await run(source, new Map([[0, [row(0), row(1)]]]));
    expect(hidden).toEqual(['LI', '12']);
    expect(leftovers).toEqual([{ text: 'LI', pages: [1] }, { text: '12', pages: [1] }]);
  });

  test('reads Arabic and Hebrew that is drawn a letter at a time, from the right', async () => {
    const { source, boxes } = await covering(['علي', 'דן'], (doc) => {
      write(doc, fromTheRight('تعليم'), fromTheRight('דנה'));
      write(doc, fromTheRight('مع علي'), fromTheRight('עם דן'));
    });
    expect((await run(source, boxes)).leftovers).toEqual([{ text: 'علي', pages: [2] }, { text: 'דן', pages: [2] }]);
  });

  test('reads Arabic and Hebrew in their order when every letter is drawn on its own from the left, as Chromium prints them', async () => {
    const source = await make((doc) => {
      write(doc, asPrinted('علي'), asPrinted('דן'));
      write(doc, asPrinted('رسالة لعلي'), asPrinted('החוזה לדן 482 עם'));
      write(doc, asPrinted('تعليم'), asPrinted('דנה 284'));
      // What a person typed is written in the order it is read.
      annotate(write(doc), { Subtype: 'Text', Contents: string('مع علي') });
      annotate(write(doc), { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('person'), V: string('עם דן') });
    });
    const boxes = new Map<number, Cover[]>([[0, [over(0, 'علي'), over(1, 'דן')]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['علي', 'דן']);
    expect(leftovers).toEqual([{ text: 'علي', pages: [1, 3] }, { text: 'דן', pages: [1, 4] }]);
    expect(named('عقد علي.pdf', hidden)).toBe(true);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
    expect(await left(source, '482', '284')).toEqual([{ text: '482', pages: [1] }, { text: '284', pages: [2] }]);
  });

  test('keeps a sentence together that has other words or a mark of its own in it', async () => {
    const source = await make((doc) => {
      write(doc, `${byLetter('signed by ')} ${asPrinted('דן כהן')} ${byLetter(' today')}`);
      // The mark over the middle letter is drawn before it, and takes no room.
      write(doc, `${byLetter('ع')} 0.5 Ts [${SIZE * 100} <${hex('\u0651')}> ${-SIZE * 100}] TJ 0 Ts ${byLetter('قو')}`);
    });
    expect((await left(source, 'by דן כהן today', 'דן', 'وقع')).map(({ text, pages }) => [text, ...pages])).toEqual([['by דן כהן today', 0], ['דן', 0], ['وقع', 1]]);
  });

  test('knows how wide a space is, whatever the scale of what is drawn', async () => {
    // Letters of the size 1, and the page ten times as large. Many programs do it like this.
    const scaled = (text: string, line: number) =>
      `ET q ${SIZE} 0 0 ${SIZE} ${LEFT} ${HEIGHT - TOP - line * LINE} cm BT /F1 1 Tf ${inBoxes(text).replaceAll('18 0 Td', '1.8 0 Td')} ET Q BT`;
    const source = await make((doc) => {
      write(doc, scaled('живота', 0), scaled('14825', 1));
      write(doc, scaled('при Иво', 0), scaled('482', 1));
      write(doc, scaled('ЛИ', 0));
    });
    const texts = ['Иво', '482', 'Ли'];
    expect(await left(source, ...texts)).toEqual(texts.map((text) => ({ text, pages: [text === 'Ли' ? 2 : 1] })));
  });

  test('looks for a text without the number of the note after it, and without what makes it bold', async () => {
    const source = await make((doc) => {
      // Made bold by drawing it twice, almost in the same place: once the whole line, and once every letter.
      const twice = `${byLetter('Ани')} 0.3 0 Td ${byLetter('Ани')}`;
      const eachTwice = [...'482'].map((digit) => `${byLetter(digit)} [${SIZE * 97}] TJ ${byLetter(digit)}`).join(' ');
      write(doc, `${whole('Иво')} ${note('1')}`, twice, eachTwice);
      write(doc, whole('при Иво'), `${whole('код')} ${note('2')} ${whole(' 482')}`, whole('на Ани'));
    });
    const boxes = new Map<number, Cover[]>([[0, [over(0, 'Иво1'), over(1, 'Ани'), over(2, '482')]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['Иво', '1', 'Ани', '482']);
    expect(leftovers).toEqual([{ text: 'Иво', pages: [1] }, { text: 'Ани', pages: [1] }, { text: '482', pages: [1] }]);
  });

  test('knows what a box is meant for that catches a letter of the next word, or the ending of a name', async () => {
    const source = await make((doc) => {
      write(doc, whole('код 482 на'), whole('от Иво Петров'), whole('с Мария Петрова на'), whole('сума 1 482 113'), whole('Ann’s car'), whole("Ali'nin evi"), whole('Miss O’Neil'));
      write(doc, whole('код 482'), whole('с Иво'), whole('Мария Петрова'), whole('113'), whole('to Ann Lee'), whole('ALİ BEY'));
      write(doc, whole('живота, 14825'), whole('д, н, П'), whole('Anna, ‘s’'), whole('type O'));
    });
    const after = (line: number, before: string, text: string): Rect => ({ ...over(line, text), x: LEFT + over(line, before).width });
    const boxes = new Map<number, Cover[]>([[0, [after(0, 'ко', 'д 482 н'), after(1, 'о', 'т Иво П'), after(2, 'с ', 'Мария Петрова н'), after(3, 'сума 1 ', '482 113'), over(4, 'Ann’s'), over(5, "Ali'nin"), after(6, 'Miss ', 'O’Neil')]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['д 482 н', 'т Иво П', 'Мария Петрова н', '482 113', 'Ann’s', "Ali'nin", 'O’Neil']);
    expect(leftovers).toEqual(['482', 'Иво', 'Мария Петрова', 'Ann', 'Ali'].map((text) => ({ text, pages: [1] })));
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  });

  test('knows a word that a box covers where its letters are set apart', async () => {
    const source = await make((doc) => {
      // Some letters are so close that no space is seen between them.
      write(doc, whole('П ОД П И С : И ВО П Е Т РО В'), whole('Ю Ан'), ['Н а', '3 4', 'г о д .'].map(whole).join(` [${-SIZE * 100}] TJ `));
      write(doc, whole('при Иво'), whole('100 юана'), whole('на 34 г.'));
      write(doc, whole('господин Ю Ан'), whole('от 3 или 4'));
    });
    const place = (line: number, before: string, text: string): Rect => ({ ...over(line, text), x: LEFT + over(line, before).width });
    const boxes = new Map<number, Cover[]>([[0, [place(0, 'П ОД П И С : ', 'И ВО'), place(1, '', 'Ю Ан'), place(2, 'Н аГ', '3 4')]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['И ВО', 'Ю Ан', '3 4']);
    expect(leftovers).toEqual([{ text: 'Ю Ан', pages: [2] }, { text: 'ИВО', pages: [1] }, { text: '34', pages: [1] }]);
  });

  test('does not take a letter in another font or a note number for the end of a word', async () => {
    const source = await make((doc) => {
      // "живота" with its middle in another font, and then the same with "Иво" alone.
      for (const line of [['ж', 'иво', 'та'], ['при ', 'Иво', ' на']]) {
        const page = write(doc, line.map((part, index) => `/F${1 + (index % 2)} ${SIZE} Tf ${whole(part)}`).join(' '));
        page.node.Resources()!.set(n('Font'), doc.context.obj({ F1: anyLetter(doc.context), F2: anyLetter(doc.context) }));
      }
      // 482 with a small raised 1 after it, which makes it no longer number.
      write(doc, `${whole('код 482')} /F1 6 Tf 4 Ts ${whole('1')} 0 Ts`);
    });
    expect(await left(source, 'Иво', '482')).toEqual([{ text: 'Иво', pages: [1] }, { text: '482', pages: [2] }]);
  });

  test('looks at fields, comments, those who wrote them, and links', async () => {
    const { source, boxes } = await covering(['Иво', '482', '王伟'], (doc) => {
      annotate(write(doc), { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('person'), V: string('Иво Петров') });
      annotate(write(doc), { Subtype: 'Text', Contents: string('Кодът е 482.'), T: string('王伟') });
      annotate(write(doc), { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.com/room/482') } });
      // An address is written in signs that not every letter is one of.
      annotate(write(doc), { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of(encodeURI('https://example.com/Иво')) } });
      annotate(write(doc), { Subtype: 'Text', Contents: string('За живота, 14825.'), T: string('王小伟') });
    });
    const { leftovers } = await run(source, boxes);
    expect(leftovers).toEqual([{ text: 'Иво', pages: [1, 4] }, { text: '482', pages: [2, 3] }, { text: '王伟', pages: [2] }]);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  });

  test('says when the page itself shows the same text outside its boxes', async () => {
    const source = await make((doc) => void write(doc, whole('Иво'), whole('подпис: Иво'), whole('живота')));
    const boxes = new Map<number, Cover[]>([[0, [over(0, 'Иво')]]]);
    const { leftovers } = await run(source, boxes);
    expect(leftovers).toEqual([{ text: 'Иво', pages: [0] }]);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  });

  /** The check of a file that was made to look as if something had been left in it. */
  const planted = async (plant: (doc: PDFDocument) => void, ...texts: string[]) =>
    (await left(await make(plant), ...texts)).map(({ text, pages }) => [text, ...pages]);

  describe('finds what is in the file but on no page:', () => {
    const plant = (build: (doc: PDFDocument, page: PDFPage) => void) => planted((doc) => build(doc, write(doc)), 'Иво', '482');

    test('a title, and a bookmark', async () => {
      const bookmark = (title: string) => plant((doc) => {
        const [outline, item] = [doc.context.nextRef(), doc.context.nextRef()];
        doc.context.assign(item, doc.context.obj({ Title: string(title), Parent: outline }));
        doc.context.assign(outline, doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
        doc.catalog.set(n('Outlines'), outline);
      });
      expect(await plant((doc) => doc.setTitle('Договор с Иво'))).toEqual([['Иво']]);
      expect(await bookmark('Стая 482')).toEqual([['482']]);
      expect(await bookmark('За живота, 14825')).toEqual([]);
    });

    test('what a field has besides its value', async () => {
      const field = (entries: Record<string, unknown>) => plant((_, page) => annotate(page, { Subtype: 'Widget', FT: 'Tx', T: string('field'), ...entries }));
      expect(await field({ FT: 'Ch', V: string('Ани'), Opt: ['Ани', 'Иво', 'Ели'].map(string) })).toEqual([['Иво']]);
      expect(await field({ TU: string('Кодът: 482') })).toEqual([['482']]);
      expect(await field({ T: string('Подпис_Иво') })).toEqual([['Иво']]);
      expect(await field({ AA: { K: { S: 'JavaScript', JS: string('if (event.value == "Иво") width = 482;') } } })).toEqual([['Иво']]);
    });

    test('a drawing that no page uses', async () => {
      const drawing = (content: string) => plant(({ context }) => {
        const look = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { Font: { F1: anyLetter(context) } } };
        context.register(context.flateStream(`BT /F1 10 Tf ${content} ET`, look as Dict));
      });
      expect(await drawing(whole('код 482'))).toEqual([['482']]);
      expect(await drawing(byLetter('при Иво'))).toEqual([['Иво']]);
      // In pieces, to space the letters out.
      expect(await drawing(`[<${hex('4')}> -20 <${hex('8')}> 15.5 <${hex('2')}>] TJ`)).toEqual([['482']]);
      // Where a drawing goes is not what it says.
      expect(await drawing(`482 0 0 482 0 0 Tm ${whole('живота, 14825')}`)).toEqual([]);
    });

    test('a description of a picture', async () => {
      const description = (xml: string) => plant(({ context }) => void context.register(context.flateStream(new TextEncoder().encode(xml), { Type: 'Metadata', Subtype: 'XML' })));
      expect(await description('<dc:creator><rdf:Seq><rdf:li>Иво Петров</rdf:li></rdf:Seq></dc:creator>')).toEqual([['Иво']]);
      expect(await description('<rdf:Description dc:creator="Иво" tiff:ImageWidth="482"/>')).toEqual([['Иво']]);
      expect(await description('<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Стая 482</rdf:li></rdf:Alt></dc:title>')).toEqual([['482']]);
      expect(await description('<x:xmpmeta xmlns:x="http://ns/482/"><tiff:ImageWidth>482</tiff:ImageWidth><dc:title>За живота</dc:title></x:xmpmeta>')).toEqual([]);
    });

    test('a file attached to a page', async () => {
      const file = (content: string, cutOff = 0) => plant((doc, page) => {
        const { dict, contents } = doc.context.flateStream(new TextEncoder().encode(content));
        const packed = doc.context.register(PDFRawStream.of(dict, contents.slice(0, contents.length - cutOff)));
        annotate(page, { Subtype: 'FileAttachment', FS: { Type: 'Filespec', F: PDFString.of('a.txt'), EF: { F: packed } } });
      });
      expect(await file('Кодът е 482.\nИво')).toEqual([['Иво'], ['482']]);
      expect(await file('14825\nживота')).toEqual([]);
      // Of a damaged one, all that comes before the damage can still be read.
      expect(await file('Кодът е 482.\nИво.\nА това е последният ред.', 20)).toEqual([['Иво'], ['482']]);
    });
  });

  test('does not take for a text what a program writes for itself', async () => {
    expect(await planted((doc) => {
      const page = write(doc);
      annotate(page, { Subtype: 'FreeText', Contents: string('бележка'), DA: PDFString.of('/Helv 12 Tf 0 g'), M: PDFString.of("D:20261205101230+02'00'"), NM: PDFString.of('3f482a') });
      for (const [index, state] of ['Yes', 'On', 'Off', '12'].entries()) annotate(page, { Subtype: 'Widget', FT: 'Btn', T: PDFString.of(`Text${index + 12}`), V: state, AS: state });
      annotate(page, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Row 482'), V: string('') });
    }, '12', '482', 'On', 'Off', 'Yes', 'PDF', 'Helv', '2026')).toEqual([]);
  });

  test('reads what lies outside the visible part of a page, and what a stamp says, by their fonts', async () => {
    const outside = await planted((doc) => {
      const page = write(doc, '');
      page.node.set(n('Resources'), doc.context.obj({ Font: { F1: coded(doc, ...'Иво482') } }));
      page.node.set(n('Contents'), doc.context.register(doc.context.stream('BT /F1 10 Tf 20 -300 Td (abc) Tj 0 -20 Td (def) Tj ET')));
    }, 'Иво', '482');
    expect(outside).toEqual([['Иво'], ['482']]);

    const stamp = await planted((doc) => {
      const look = doc.context.stream('BT /F1 10 Tf 2 2 Td (abc) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20], Resources: { Font: { F1: coded(doc, ...'Иво') } } });
      annotate(write(doc), { Subtype: 'Stamp', AP: { N: doc.context.register(look) } });
    }, 'Иво');
    expect(stamp).toEqual([['Иво']]);

    // And the other way round: on the page "482" is how this font writes "дом".
    expect(await planted((doc) => {
      const page = write(doc, '');
      const table = '1 begincodespacerange <00> <ff> endcodespacerange 3 beginbfchar <34> <0434> <38> <043e> <32> <043c> endbfchar';
      page.node.set(n('Resources'), doc.context.obj({ Font: { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', ToUnicode: doc.context.register(doc.context.stream(table)) } } }));
      page.node.set(n('Contents'), doc.context.register(doc.context.stream('BT /F1 10 Tf 20 300 Td (482) Tj ET')));
    }, '482', 'дом')).toEqual([['дом', 0]]);
  });

  test('looks for the whole word when a box covers only a part of it', async () => {
    // The last digits of a number, the day of a date, and a name with its first letter left out by mistake.
    const lines = ['ЕГН 8501011234', '12.05.1985', 'Иво'];
    const source = await make((doc) => {
      write(doc, ...lines.map(whole));
      write(doc, whole('ЕГН: 8501011234'), whole('роден на 12.05.1985 г.'), whole('при Иво'));
      write(doc, whole('няма 234, няма 850101'));
    });
    const part = (line: number, from: number, letters: number): Rect => ({ ...over(line, 'о'.repeat(letters)), x: LEFT + from });
    const boxes = new Map<number, Cover[]>([[0, [part(0, 103, 3), part(1, 0, 2), part(2, SIZE, 2)]]]);
    const { hidden, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(['234', '12', 'во']);
    expect(leftovers).toEqual([
      { text: '234', pages: [2] }, { text: '8501011234', pages: [1] }, { text: '12.05.1985', pages: [1] }, { text: 'Иво', pages: [1] },
    ]);
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  });
});

describe('the name of the file', () => {
  test.each(['Договор Иво.pdf', 'Иво_договор.pdf', 'ДоговорИво2026.pdf', '合同王伟.pdf', '김철수.pdf', 'код-482.pdf', 'IMG482.pdf', 'И_В.pdf'])('%s says a short text', (name) => {
    expect(named(name, ['Иво', '王伟', '김철수', '482', 'И. В'])).toBe(true);
  });

  test.each(['За живота.pdf', 'договор-14825.pdf', '王小伟.pdf', 'scan 2026-12-05.pdf', 'И.pdf'])('%s says none', (name) => {
    expect(named(name, ['Иво', '王伟', '482', '12', 'И', '5'])).toBe(false);
  });
});

describe('what the tool says it has searched for', () => {
  /** The texts of the panel at the end, as they are read out. */
  const panel = async (hidden: string[], leftovers: Leftover[] = [], unreadOn: number[] = [], alsoPictures = 0, closed: Closed[] = [], unseenOn: number[] = [], changed = 0) => {
    const outcome = createElement(Outcome, {
      result: { bytes: new Uint8Array(), pictures: 1, alsoPictures, changed, ...sought(hidden), exposed: [], leftovers, unreadOn, unseenOn, fontTellsOn: [], stoppedOn: [], closed, named: false },
      upToDate: true, isTaken: true, onCover: () => {}, covering: null, added: 0, onDownload: () => {}, onShow: () => {},
    });
    const { prelude } = await prerender(createElement(LangContext, { value: 'en' }, outcome));
    return (await new Response(prelude).text()).replace(/<li[^>]*>/g, ' * ').replace(/<!--.*?-->|<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  };

  test('is only what the check looks for', () => {
    expect(sought(['Иво', 'И', '482', '5', '王', '王伟', 'Мария Петрова'])).toEqual({ searched: ['Иво', '482', '王伟', 'Мария Петрова'], tooShort: ['И', '5', '王'], unread: [] });
  });

  test('is told apart from what is too short to search for', async () => {
    const text = await panel(['Иво', '5', '王']);
    expect(text).toContain(`${en.searched} * Иво `);
    expect(text).toContain(`${en.tooShort} * 5 * 王 `);
  });

  test('is nothing when nothing could be searched for', async () => {
    const text = await panel(['5']);
    expect(text).toContain(`${en.tooShort} * 5 `);
    expect(text).not.toContain(en.searched);
    // There was a text, so it is not a scan or a picture that was covered.
    expect(text).not.toContain(en.nothingToSearch);
    expect(await panel([])).toContain(en.nothingToSearch);
  });

  test('is nothing for a box on blank paper, and that is neither a scan nor a picture', async () => {
    const blank = await PDFDocument.create();
    blank.addPage([300, 200]);
    const { saved } = await download(await blank.save(), [{ page: 0, x: 40, y: 40, width: 100, height: 20 }]);
    expect(saved).toMatchObject({ searched: [], tooShort: [], unread: [], leftovers: [] });
    expect(await panel([])).toContain('the boxes cover only pictures and empty space');
  });

  test('does not leave out what is too short when something else was found', async () => {
    const text = await panel(['Мария Петрова', '5'], [{ text: 'Мария Петрова', pages: [1] }]);
    expect(text).toContain(en.stillThere);
    expect(text).toContain(`${en.tooShort} * 5 `);
  });

  test('is never said without a word about pictures and scans, among what is left to do by hand', async () => {
    const found = [{ text: 'Иво', pages: [1] }];
    expect(await panel(['Иво'])).toContain(`${en.searched} * Иво ${en.blind} ${en.dropped} `);
    expect(await panel(['Иво', '5'])).toContain(`${en.tooShort} * 5 ${en.blind} `);
    expect(await panel([])).toContain(`${en.nothingToSearch} ${en.blind} `);
    expect(await panel(['Иво'], [], [], 0, [], [1])).toContain(`${en.searchedRest} * Иво ${en.blind} `);
    // The same text is elsewhere too, so nothing is ready. Whoever takes the file as it is gets to see no other message than this one.
    expect(await panel(['Иво'], found)).toContain(`${en.downloadAnyway} ${en.blind} `);
    expect(await panel(['Иво', '5'], found)).toContain(`${en.tooShort} * 5 ${en.blind} `);
  });

  test('names a text of which not every letter could be read, and does not say that there was none', async () => {
    const text = await panel(['Иво', '�िया', '�ी']);
    expect(text).toContain(`${en.searched} * Иво `);
    expect(text).toContain(`${en.unread} * �िया * �ी `);
    expect(await panel(['�ी'])).not.toContain(en.nothingToSearch);
    expect(await panel(['Иво', '�ी'], [{ text: 'Иво', pages: [1] }])).toContain(`${en.unread} * �ी `);
  });

  test('is not said to be gone from pages of which not every letter could be read', async () => {
    expect(await panel(['Иво', '5'], [], [1, 4])).toContain(`${en.searched} * Иво ${en.unreadOn('2 and 5', 2)} ${en.tooShort} * 5 `);
    expect(await panel(['Иво'], [{ text: 'Иво', pages: [2] }], [1])).toContain(en.unreadOn('2', 1));
    // Nothing was searched for, so nothing can have been missed.
    expect(await panel(['5'], [], [1])).not.toContain(en.unreadOn('2', 1));
  });

  test('comes with a word about the other pages that became pictures, whatever was found', async () => {
    expect(await panel(['Иво'], [], [], 1)).toContain(`${en.nowPictures(1)} ${en.alsoPictures(1)} ${en.searched} `);
    expect(await panel(['Иво'], [{ text: 'Иво', pages: [1] }], [], 3)).toContain(en.alsoPictures(3));
    expect(await panel(['Иво'], [], [], 0, [], [], 1)).toContain(`${en.nowPictures(1)} ${en.changed(1)} ${en.searched} `);
    expect(await panel(['Иво'], [{ text: 'Иво', pages: [1] }], [], 1, [], [], 2)).toContain(`${en.alsoPictures(1)} ${en.changed(2)} `);
    expect(await panel(['Иво'])).toContain(`${en.nowPictures(1)} ${en.searched} `);
  });

  test('is not said to be gone from what nobody could look into. That is named, with how many there are and on which pages', async () => {
    const data = { count: 2, pages: [0, 2] };
    const closed = [{ name: 'Бюджет.xlsx', count: 1, pages: [0] }, data];
    const named = `${en.closed} * Бюджет.xlsx Page 1 * ${en.closedData} × 2 Page 1 Page 3 ${en.closedFiles} ${en.closedNext} `;
    const text = await panel(['Иво'], [], [], 0, closed);
    expect(text).toContain(`${en.nowPictures(1)} ${named}${en.searchedRest} * Иво `);
    expect(text).not.toContain(en.searched);
    // Also when there was nothing to search for, and when something was found.
    expect(await panel([], [], [], 0, closed)).toContain(named);
    expect(await panel(['Иво'], [{ text: 'Иво', pages: [1] }], [], 0, closed)).toContain(named);
    // Without an attached file there is nothing that the person could open.
    expect(await panel(['Иво'], [], [], 0, [data])).toContain(`${en.closed} * ${en.closedData} × 2 Page 1 Page 3 ${en.closedNext} `);
  });

  test('comes after the pages on which something could not be shown, for there nobody knew to put a box', async () => {
    const unseen = `${en.unseenOn('2 and 5', 2)} * Page 2 Page 5 `;
    const text = await panel(['Иво'], [], [], 0, [], [1, 4]);
    expect(text).toContain(` ${en.unseen} ${unseen}${en.downloadAnyway} ${en.nowPictures(1)} ${en.searchedRest} * Иво `);
    expect(text).not.toContain(en.done);
    expect(text).not.toContain(en.searched);
    // Also when something was found, and whoever covers that has still not seen this.
    expect(await panel(['Иво'], [{ text: 'Иво', pages: [1] }], [], 0, [], [1, 4])).toContain(unseen);
    // A file that was seen whole is ready.
    expect(await panel(['Иво'])).toContain(` ${en.done} ${en.nowPictures(1)} ${en.searched} `);
  });

  test('names a short text next to a longer one that only has the same letters in it', async () => {
    const found = [{ text: 'договор 14825', pages: [1] }, { text: '482', pages: [1] }, { text: '14825', pages: [1] }];
    const text = await panel(['договор 14825', '482'], found);
    expect(text).toContain('* договор 14825 Page 2 * 482 Page 2');
    expect(text).not.toContain('* 14825');
  });

  test('names one of two texts that are the same but for their spaces', async () => {
    const text = await panel(['И ВО', 'И В О'], [{ text: 'И ВО', pages: [1] }, { text: 'И В О', pages: [1] }]);
    expect(text).toContain('* И ВО Page 2');
    expect(text).not.toContain('* И В О');
  });
});

// ---------------------------------------------------------- any texts, any pages

test('whatever the texts and the pages are: what is said to be gone is not in the file, and what is found the button covers', async () => {
  // The same numbers every run.
  let seed = 7;
  const below = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return (seed >> 8) % limit;
  };
  const pick = <T,>(list: readonly T[]): T => list[below(list.length)]!;
  // Few letters, so that the short words turn up inside the longer ones all the time.
  const writings = [
    { letters: [...'авио'], joined: false }, { letters: [...'nаé'.normalize('NFC')], joined: false }, { letters: [...'482'], joined: false },
    { letters: [...'علي'], joined: false }, { letters: [...'王伟小'], joined: true }, { letters: [...'田中の'], joined: true }, { letters: [...'수숙철김'], joined: true },
  ];
  const word = (letters: string[], least: number, most: number) => Array.from({ length: least + below(most - least + 1) }, () => pick(letters)).join('');
  const draws = [whole, whole, byLetter];
  let [found, gone] = [0, 0];

  for (let round = 0; round < 25; round++) {
    const texts = [...new Set(Array.from({ length: 3 }, () => word(pick(writings).letters, 2, 3)))];
    const pages = Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => {
      const { letters, joined } = pick(writings);
      // Numbers with a word between them: side by side they could be one, in groups.
      const words = Array.from({ length: 4 }, (_, index) => (letters.includes('4') && index % 2 ? 'код' : word(letters, 2, 6)));
      return words.join(joined ? '' : ' ');
    }));
    const { source, boxes } = await covering(texts, (doc) => pages.forEach((lines) => void write(doc, ...lines.map((line) => pick(draws)(asSeen(line))))));
    const { hidden, bytes, leftovers } = await run(source, boxes);
    expect(hidden).toEqual(texts);

    // What pdf.js reads from the finished file, taken apart without any of the code that is under test.
    const file = await open(bytes);
    const written = await Promise.all(Array.from({ length: file.numPages }, async (_, index) => {
      const { items } = await (await file.getPage(index + 1)).getTextContent();
      const lines: string[][] = [[]];
      for (const item of items) {
        if (!('str' in item)) continue;
        lines.at(-1)!.push(item.str);
        if (item.hasEOL) lines.push([]);
      }
      // The letters of Arabic that are drawn one at a time come in the order they were drawn, from the left.
      return lines.map((pieces) => (/\p{sc=Arab}/u.test(pieces.join('')) ? pieces.reverse() : pieces).join('')).join('\n').normalize('NFC');
    }));
    for (const text of texts) {
      const joined = /[\p{sc=Han}\p{sc=Hira}\p{sc=Hang}]/u.test(text);
      // In Arabic "and", "to" and "by" are a letter on the front of the word.
      const itself = joined ? new RegExp(text) : new RegExp(`^(?:و?[لب]?)${text}$`);
      const there = written.flatMap((said, index) => ((joined ? [said.replace(/\s/g, '')] : said.split(/[^\p{L}\p{M}\p{N}]+/u)).some((one) => itself.test(one)) ? [index] : []));
      expect({ text, pages: leftovers.find((leftover) => leftover.text === text)?.pages ?? [] }).toEqual({ text, pages: there });
      if (there.length > 0) found++;
      else gone++;
    }
    expect((await run(source, await coverThere(source, boxes, leftovers))).leftovers).toEqual([]);
  }
  // Enough of both for this to mean something.
  expect(Math.min(found, gone)).toBeGreaterThan(20);
}, 60_000);
