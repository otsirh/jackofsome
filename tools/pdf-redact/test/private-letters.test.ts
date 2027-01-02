import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { asLetters } from '../src/engine/same.ts';
import { download } from './download.ts';

/** The letters that have a name, as pdf.js knows them: it has the list of Adobe in it, line by line. */
const NAMED = new Map(Array.from(
  readFileSync(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs`, 'utf8').matchAll(/^ {2}t\.(\w+) = 0x([0-9a-f]{4});$/gm),
  ([, name, code]) => [name!, String.fromCharCode(parseInt(code!, 16))],
));
/** Of a name like `eightoldstyle` or `Psmall` that of the letter: a small capital is a small letter. */
const plain = (name: string) => {
  const [, letter, kind] = /^(\w+?)(oldstyle|small|superior|inferior)$/.exec(name) ?? [];
  const own = letter && NAMED.get(letter);
  return own && (kind === 'small' ? own.toLowerCase() : own);
};

test('every letter that a font has in another shape is read as the letter that it is', () => {
  const variants = [...NAMED].filter(([name, sign]) => /\p{Co}/u.test(sign) && plain(name));
  expect(variants.length).toBeGreaterThan(90);
  // An accent or a dash tells nothing of a text.
  const isLetter = (text: string) => /[\p{L}\p{N}$¢&!?¡¿.,]/u.test(text);
  const read = variants.filter(([name]) => isLetter(plain(name)!)).map(([name, sign]) => [name, asLetters(sign)]);
  expect(read).toEqual(variants.filter(([name]) => isLetter(plain(name)!)).map(([name]) => [name, plain(name)]));
});

test('so are the marks of Thai that a font has in more than one place, and the letters that Serbian writes in another way', () => {
  const THAI = /^(mai|nikhahit|sara|thanthakhat)\w*?(?=(?:low|upper)?(?:left|right)thai$)/;
  const marks = [...NAMED].filter(([name, sign]) => THAI.test(name) && /\p{Co}/u.test(sign));
  expect(marks.length).toBeGreaterThan(15);
  expect(marks.map(([name, sign]) => [name, asLetters(sign)])).toEqual(marks.map(([name]) => [name, NAMED.get(`${THAI.exec(name)![0]}thai`)]));
  // The same words from a font for Windows.
  expect(asLetters('ท\uf70a ที\uf70a ป\uf701น น\uf70b\uf718')).toBe('ท่ ที่ ปิน นุ้');
  expect(['afii10063', 'afii10064', 'afii10192', 'afii10831', 'afii10832'].map((name) => asLetters(NAMED.get(name)!)).join('')).toBe('гбдпт');
});

test('a sign that only its font knows stays what it is', () => {
  for (const sign of '\uf0b7\uf04a\uf740\uf8ff\ue000') expect(asLetters(sign)).toBe(sign);
});

/** Two pages. The letters of F2 are what this table says, and on the second page the name is ordinary text. */
const contract = (table: string, line: string) => rawPdf('contract.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
  3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 7 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
  4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 8 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 9 0 R >>',
  7: stream(line),
  8: stream('BT /F1 12 Tf 40 40 Td (Maria Petrova) Tj ET'),
  9: stream(`1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfrange ${table} endbfrange`),
}).bytes;
const BOX = { x: 35, y: 45, width: 100, height: 22 };

test('a word in such signs is not passed over in silence, neither under a box nor on another page', async () => {
  const bytes = contract('<41> <7a> <e041>', 'BT /F2 12 Tf 40 40 Td (Maria Petrova) Tj ET');
  const { saved: under } = await download(bytes, [BOX]);
  expect([under.unread.length, [...under.searched]]).toEqual([1, []]);
  expect((await download(bytes, [{ ...BOX, page: 1 }])).saved).toMatchObject({ leftovers: [], unreadOn: [0] });
});

test('but the dot before a line is no letter', async () => {
  const lines = [20, 40, 60].map((y) => `BT /F2 12 Tf 40 ${y} Td (l) Tj /F1 12 Tf 20 0 Td (one more line) Tj ET`).join(' ');
  expect((await download(contract('<6c> <6c> <f0b7>', lines), [{ ...BOX, page: 1 }])).saved).toMatchObject({ leftovers: [], unreadOn: [] });
});
