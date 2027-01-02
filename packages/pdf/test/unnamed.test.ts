import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { insideFont } from '../../e2e/src/samples/insideFont.ts';
import { outsideFont, rawPages, rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { OPS } from '../src/pdfjs.ts';
import { areCounted, markUnnamed } from '../src/unnamed.ts';

const PDFJS = `${process.cwd()}/node_modules/pdfjs-dist/`;
// The very file that the site has, and with the same behind it as in `worker.ts`. See `letters.test.ts`.
const script = `${readFileSync(`${PDFJS}legacy/build/pdf.worker.min.mjs`, 'utf8')}\n(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, ${areCounted}, FontRendererFactory);\n//# sourceURL=worker.js`;
await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);

type Font = Record<number, string | Stream>;

/** What is read on a page that has these codes in this font, which is object 10. */
async function read(codes: string, font: Font | Promise<Font>): Promise<string> {
  const { bytes } = rawPdf('unnamed.pdf', {
    ...rawPages(['']), 3: '<< /Font << /F1 10 0 R >> >>', 5: stream(`BT /F1 9 Tf 60 742 Td ${codes} Tj ET`), ...(await font),
  });
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0, cMapUrl: `${PDFJS}cmaps/`, standardFontDataUrl: `${PDFJS}standard_fonts/` }).promise;
  const page = await doc.getPage(1);
  const { items } = await page.getTextContent({ disableNormalization: true });
  const { fnArray, argsArray } = await page.getOperatorList();
  await doc.loadingTask.destroy();
  const glyphs = (argsArray[fnArray.indexOf(OPS.showText)] as [{ unicode: string; fontChar: string; operatorListId?: string }[]])[0];
  const text = items.map((item) => ('str' in item ? item.str : '')).join('');
  // What is drawn says the same. And it is drawn as ever: each letter with a shape of its own.
  expect(glyphs.map(({ unicode }) => unicode).join('').trim()).toBe(text);
  expect(new Set(glyphs.map(({ fontChar, operatorListId = fontChar }) => operatorListId)).size).toBe(glyphs.length);
  return text;
}

/** The letters with these codes, one after another. */
const from = (code: number, letters: string) => Object.fromEntries(Array.from(letters, (letter, index) => [code + index, letter]));
/** The letters with the codes that they have everywhere. */
const asEver = (letters: string) => Object.fromEntries(Array.from(letters, (letter) => [letter.charCodeAt(0), letter]));
/** A font that draws its letters with commands. Their names are all that it says of them. */
const drawn = (names: Record<number, string>): Font => {
  const codes = Object.keys(names).map(Number);
  const all = Array.from({ length: codes.at(-1)! - codes[0]! + 1 }, (_, index) => names[codes[0]! + index] ?? '.notdef');
  return {
    10: `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 900 900] /FontMatrix [.001 0 0 .001 0 0] /FirstChar ${codes[0]} /LastChar ${codes.at(-1)} /Widths [${all.map((name) => (name === '.notdef' ? 0 : 900)).join(' ')}] /Encoding << /Differences [${codes[0]} ${all.map((name) => `/${name}`).join(' ')}] >> /CharProcs << ${Object.values(names).map((name) => `/${name} 11 0 R`).join(' ')} >> >>`,
    11: stream('900 0 0 0 900 900 d1 0 0 800 800 re f'),
  };
};
const named = (code: number, count: number, name: (index: number) => string) => drawn(Object.fromEntries(Array.from({ length: count }, (_, index) => [code + index, name(index)])));
/** A font with two bytes for each letter, which the file holds. */
const wide = async (says: string, { ordering = 'Identity', encoding = 'Identity-H', more = '' } = {}): Promise<Font> => {
  const { 11: descriptor, 12: file } = await insideFont(10, from(1, 'Мария'));
  return {
    10: `<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Own /Encoding /${encoding} /DescendantFonts [13 0 R] ${says} >>`,
    11: descriptor!,
    12: file!,
    13: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEF+Own /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 0 >> /DW 600 /FontDescriptor 11 0 R ${more} >>`,
  };
};
/** The letters that a font says its codes are. */
const table = (...lines: string[]) => stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange ${lines.length} beginbfchar ${lines.join(' ')} endbfchar endcmap end end`);
/** Which shape each code has. */
const shapes = (places: Record<number, number>) => {
  const list = Buffer.alloc(0x900);
  for (const [code, shape] of Object.entries(places)) list.writeUInt16BE(shape, 2 * Number(code));
  return stream(list);
};
const MANY = 'абвгдежзийклмнопрстуфхцчшщъьюяАБВГДЕЖЗИЙКЛМНОП';
const all = (font: Record<number, string>) => `<${Buffer.from(Object.keys(font).map(Number)).toString('hex')}>`;

test.each<[what: string, codes: string, font: Font | Promise<Font>, text: string]>([
  ['numbers from 33 on', '<2122232425>', insideFont(10, from(33, 'Мария')), '�����'],
  // The first of these numbers were never letters anyway. Those from 33 on look like some.
  ['numbers from 1 on', all(from(1, MANY)), insideFont(10, from(1, MANY)), '�'.repeat(MANY.length)],
  ['numbers from 1 on, and among them that of a space', '<0102030405>', insideFont(10, from(1, 'Ма ян')), '�����'],
  ['numbers from 33 on, and a space where it always is', '<212220232425>', insideFont(10, { 32: ' ', ...from(33, 'Мария') }), '�� ���'],
  ['numbers in place of names', '<2122232425>', named(33, 5, (index) => `g${index + 1}`), '�����'],
  ['numbers in place of names, as pdf.js takes them for letters', '<2122232425>', named(33, 5, (index) => `G${41 + index}`), '�����'],
  ['two bytes and no table', '<00010024>', wide(''), '��'],
  ['two bytes, no table, and a list of shapes that are counted in another font', '<00240044>', { ...(await wide('', { more: '/CIDToGIDMap 14 0 R' })), 14: shapes({ 3: 3, 0x24: 1, 0x44: 2 }) }, '��'],
  ['a table without one of its letters', '<000100240002>', { ...(await wide('/ToUnicode 14 0 R')), 14: table('<0001> <041C>', '<0002> <0430>') }, 'М�а'],
])('a letter that a font in the file does not name is not read as another one: %s', async (_, codes, font, text) => {
  expect(await read(codes, font)).toBe(text);
});

test.each<[what: string, codes: string, font: Font | Promise<Font>, text: string]>([
  ['not in the file', '(Ivan #1)', { 10: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' }, 'Ivan #1'],
  ['the codes that letters have everywhere', '(Contra!)', insideFont(10, asEver('!Canort')), 'Contra!'],
  ['a whole font', '(Contra!)', insideFont(10, from(32, Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('')), { name: 'Own' }), 'Contra!'],
  ['a sign in front of a list', '(l)', insideFont(10, { 108: '•' }), 'l'],
  ['an encoding that has a name', '(!"#$%)', insideFont(10, from(33, '!"#$%'), { says: '/Encoding /WinAnsiEncoding' }), '!"#$%'],
  ['names of letters', '<2122232425>', drawn(from(33, 'Mario')), 'Mario'],
  ['names of letters in the font itself', '(Contra!)', {
    10: '<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+Own /FirstChar 33 /LastChar 116 /Widths [333] /FontDescriptor 11 0 R >>',
    11: '<< /Type /FontDescriptor /FontName /ABCDEF+Own /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 /FontFile3 12 0 R >>',
    12: stream(readFileSync(`${PDFJS}standard_fonts/FoxitSerif.pfb`), '/Subtype /Type1C'),
  }, 'Contra!'],
  ['names that nobody knows', '(AB)', drawn({ 65: 'swash', 66: 'swash.b' }), 'AB'],
  ['a name that says which shape of a letter it is', '<010203>', drawn({ 1: 'eight.oldstyle', 2: 'p.sc', 3: 'uni0416.alt' }), '8pЖ'],
  ['a name for letters that are written together', '<010203>', drawn({ 1: 'f_j', 2: 's_t.swash', 3: 's' }), 'fjsts'],
  ['the codes for names, as pdfTeX has them', '(Contra!)', drawn(Object.fromEntries(Array.from('!Canort', (letter) => [letter.charCodeAt(0), `a${letter.charCodeAt(0)}`]))), 'Contra!'],
  ['a table', '<2122232425>', { ...(await insideFont(10, from(33, 'Мария'), { says: '/ToUnicode 14 0 R' })), 14: table(...Array.from('Мария', (letter, index) => `<${(33 + index).toString(16)}> <0${letter.charCodeAt(0).toString(16)}>`)) }, 'Мария'],
  ['a collection of letters', '<76F47B2C>', wide('', { ordering: 'Japan1', encoding: 'UniJIS-UCS2-H' }), '直第'],
  ['letters as the codes of a list of shapes', '<041C0430>', { ...(await wide('', { more: '/CIDToGIDMap 14 0 R' })), 14: shapes({ 13: 3, 0x41c: 1, 0x430: 2 }) }, 'Ма'],
  ['two bytes, and not in the file', '<76F47B2C>', outsideFont(10), '直第'],
])('what a font does say stays as it is read: %s', async (_, codes, font, text) => {
  expect(await read(codes, font)).toBe(text);
});

/** What a file says to keep others from copying its text. */
const asSpaces = (sign: string) => table(...Array.from({ length: 5 }, (_, index) => `<${(33 + index).toString(16)}> <${sign}>`));

test.each<[what: string, font: Font | Promise<Font>, text: string]>([
  ['as a space', insideFont(10, from(33, 'Мария'), { says: '/ToUnicode 14 0 R' }).then((font) => ({ ...font, 14: asSpaces('0020') })), '�����'],
  ['as something that takes no room', insideFont(10, from(33, 'Мария'), { says: '/ToUnicode 14 0 R' }).then((font) => ({ ...font, 14: asSpaces('200B') })), '�����'],
  ['as a space, where the file does not have the font', { ...outsideFont(10), 10: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 14 0 R >>', 14: asSpaces('00A0') }, '�����'],
  ['and a space is none of them', insideFont(10, from(33, 'Ма ия'), { says: '/ToUnicode 14 0 R' }).then((font) => ({ ...font, 14: asSpaces('0020') })), '�� ��'],
])('a letter that can be seen is not passed over where the file says that it cannot: %s', async (_, font, text) => {
  expect(await read('<2122232425>', font)).toBe(text);
});

test('a hyphen that only divides a word at the end of its line is read like any other that can be seen', async () => {
  const letters = { 45: '-', 65: 'М', 66: 'а' };
  expect(await read('(AB-)', insideFont(10, letters, { says: '/ToUnicode 14 0 R' }).then((font) => ({ ...font, 14: table('<2D> <00AD>', '<41> <041C>', '<42> <0430>') })))).toBe('Ма-');
});
