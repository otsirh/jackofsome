import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFObject } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test, vi } from 'vitest';
import { stream } from '../../e2e/src/samples/rawPdf.ts';
import { IN_TEX, letterNamed, nameIn, STANDARD_NAMES } from '../src/fonts/encodings.ts';
import { Cff } from '../src/fonts/cff.ts';
import { cutFonts } from '../src/fonts/index.ts';
import { meaningsIn } from '../src/fonts/meanings.ts';
import { TrueType } from '../src/fonts/truetype.ts';
import { Type1 } from '../src/fonts/type1.ts';
import { shownIn, TOLD_APART } from '../src/shown.ts';
import { cff } from './cff.ts';
import { advanceOf, box, called, descriptor, document, fontFile, inOrder, join, lookup, outlines, PROGRAMS, sizeOf, toUnicode, trueType, words } from './fonts.ts';
import './ownWorker.ts';
import { numbers, type1 } from './type1.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

type Objects = Parameters<typeof document>[2];

const HIDDEN = 'Мартин';
const DRAWING = '/Type /XObject /Subtype /Form /BBox [0 0 600 800]';
/** A font with these letters, by the order in which they come up, as the objects from number 20 on. */
const ordered = (letters: string[], says = '', more: Objects = {}): Objects => ({
  20: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Own /FirstChar 1 /LastChar ${letters.length} /Widths [${letters.map(advanceOf).join(' ')}] /FontDescriptor 21 0 R /ToUnicode 23 0 R ${says} >>`,
  21: '<< /Type /FontDescriptor /FontName /AAAAAA+Own /Flags 4 /FontBBox [0 0 900 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 22 0 R >>',
  22: stream(trueType(letters, { cmap: lookup(letters.map((_, index) => index + 1)) })),
  23: toUnicode(letters, (letter) => letters.indexOf(letter) + 1, 2),
  ...more,
});
/** A text in this font, in hexadecimal. */
const codes = (text: string, letters: string[]) => `<${Array.from(text, (letter) => (letters.indexOf(letter) + 1).toString(16).padStart(2, '0')).join('')}>`;

/** What the pages of a file show, each in short as for a comparison, and the texts on them as the tools read them. */
async function shown(bytes: Uint8Array): Promise<{ looks: (string | null)[]; texts: string[] }> {
  const [compared, doc] = await Promise.all([TOLD_APART, {}].map((how) => getDocument({ data: bytes.slice(), verbosity: 0, ...how }).promise));
  const look = await shownIn(compared!);
  const [looks, texts]: [(string | null)[], string[]] = [[], []];
  for (let index = 0; index < doc!.numPages; index++) {
    looks.push(await look(index));
    const { items } = await (await doc!.getPage(index + 1)).getTextContent();
    texts.push(items.map((item) => ('str' in item ? item.str : '')).join(''));
  }
  await Promise.all([compared, doc].map((one) => one!.loadingTask.destroy()));
  return { looks, texts };
}

/** Cuts the fonts of a document to what its second page shows, and looks at that page before and after. */
async function cut(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const telling = await cutFonts(doc, [1]);
  const made = await doc.save();
  const [before, after] = [await shown(bytes), await shown(made)];
  expect(after.looks[1]).toBe(before.looks[1]);
  return { telling, doc: await PDFDocument.load(made), text: after.texts[1], before: before.texts[1] };
}
/** All that the objects of a document say. Those that nothing leads to any more are still among them: no copy has been made yet. */
const said = (doc: PDFDocument) => doc.context.enumerateIndirectObjects().map(([, object]) => String(object)).join('\n');

describe('a page looks and reads as before', () => {
  const LETTERS = inOrder([HIDDEN, 'Опит 1']);

  test.each<[string, string, string?, Objects?]>([
    // Two of its codes are for no letter of the font.
    ['its text is written in all the ways there are', `BT /F1 12 Tf 50 700 Td 14 TL (\\007\\010\\t\\n) Tj <00 f> Tj [${codes('О', LETTERS)} -200 ${codes('пит', LETTERS)}] TJ ${codes('Опит', LETTERS)} ' 0 1 ${codes('тип', LETTERS)} " ET`],
    ['the font is set by the state of the page', `/G gs BT 50 700 Td ${codes('Опит', LETTERS)} Tj ET`, '/ExtGState << /G << /Font [20 0 R 12] >> >>'],
    ['a drawing goes on with the font around it', 'BT /F1 12 Tf 50 700 Td /X Do ET', '/XObject << /X 30 0 R >>', { 30: stream(`BT ${codes('тип', LETTERS)} Tj ET`, '/Type /XObject /Subtype /Form /BBox [0 0 600 800]') }],
    ['a pattern is written in it', '/Pattern cs /P scn 0 0 300 300 re f', '/Pattern << /P 30 0 R >>', {
      30: stream(`BT /F1 12 Tf 5 5 Td ${codes('тип', LETTERS)} Tj ET`, '/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 50 50] /XStep 50 /YStep 50 /Resources << /Font << /F1 20 0 R >> >>'),
    }],
  ])('%s', async (_, content, more = '', objects = {}) => {
    const hidden = `BT /F1 12 Tf 50 700 Td ${codes(HIDDEN, LETTERS)} Tj ET`;
    const { telling, doc, text, before } = await cut(document([hidden, content], `/F1 20 0 R >> ${more} /Own <<`, { ...ordered(LETTERS), ...objects }));
    expect([telling, text]).toEqual([[], before]);
    expect(said(doc)).not.toContain('/BaseFont /AAAAAA+Own');
  });

  test('a note on it has a look of its own', async () => {
    const note = `<< /Type /Annot /Subtype /FreeText /Rect [50 600 300 640] /F 4 /Contents () /DA (/F1 12 Tf) /AP << /N 31 0 R >> >>`;
    const file = document([`BT /F1 12 Tf 50 700 Td ${codes(HIDDEN, LETTERS)} Tj ET`, ''], '/F1 20 0 R', {
      ...ordered(LETTERS), 5: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Annots [30 0 R] >>', 30: note,
      31: stream(`BT /F1 12 Tf 5 5 Td ${codes('тип', LETTERS)} Tj ET`, '/Type /XObject /Subtype /Form /BBox [0 0 250 40] /Resources << /Font << /F1 20 0 R >> >>'),
    });
    const { telling, doc } = await cut(file);
    expect(telling).toEqual([]);
    expect(said(doc)).not.toContain('/BaseFont /AAAAAA+Own');
  });

  /** A page with a field that somebody can type in, and a font for it among what the form or the look of the field has. */
  const form = (font: Objects, { all = '', own = '', text }: { all?: string; own?: string; text: string }) => document([`BT /F1 12 Tf 50 700 Td ${text} Tj ET`, ''], '/F1 20 0 R', {
    ...font, 1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [30 0 R] ${all} >> >>`, 5: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Annots [30 0 R] >>',
    30: `<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V () /Rect [50 600 300 640] /F 4 ${own} /AP << /N 31 0 R >> >>`,
    31: stream(`BT /F1 12 Tf 5 5 Td ${text} Tj ET`, '/Type /XObject /Subtype /Form /BBox [0 0 250 40] /Resources << /Font << /F1 20 0 R >> >>'),
  });

  test.each([
    ['the field names it, and the form has it in a list', { all: '/DR << /Font << /F2 20 0 R >> >>', own: '/DA (/F2 12 Tf)' }],
    ['the field names it, and its look has it', { own: '/DA (/F1 12 Tf)' }],
    ['the form names it for all fields, and the look of one has it', { all: '/DA (0 g /F#31 0 Tf)' }],
  ])('a font to fill in a field with keeps all its letters: %s', async (_, offered) => {
    const { telling, doc } = await cut(form(ordered(LETTERS), { ...offered, text: codes('тип', LETTERS) }));
    expect([telling, said(doc).includes('/BaseFont /AAAAAA+Own')]).toEqual([[1], true]);
  });

  test('the letters of a font to fill in a field with are drawings, and the font that they write with has only what they need', async () => {
    const letters = inOrder([HIDDEN]);
    const { telling, doc } = await cut(document([`BT /F1 12 Tf ${codes(HIDDEN, letters)} Tj ET`, ''], '/F1 20 0 R', {
      ...ordered(letters), 1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [30 0 R] >> >>', 5: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Annots [30 0 R] >>',
      // Nobody has typed anything yet.
      30: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /Rect [50 600 300 640] /F 4 /DA (/F2 12 Tf) /AP << /N 31 0 R >> >>',
      31: stream('', `${DRAWING} /Resources << /Font << /F2 32 0 R >> >>`),
      32: `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 0 0] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 1 /LastChar 1 /Widths [1000] /Encoding << /Type /Encoding /Differences [1 /a] >> /CharProcs << /a 33 0 R >> /Resources << /Font << /F1 20 0 R >> >> >>`,
      33: stream(`1000 0 d0 BT /F1 1000 Tf ${codes('т', letters)} Tj ET`),
    }));
    expect([telling, said(doc).includes(`/Widths [ ${letters.map(advanceOf).join(' ')} ]`), said(doc).includes(`/Widths [ ${advanceOf('т')} ]`)]).toEqual([[], false, true]);
  });

  test('a font that is not in the file tells nothing if it lists the widths of all its signs', async () => {
    const font = { 20: `<< /Type /Font /Subtype /TrueType /BaseFont /ArialMT /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${Array.from({ length: 224 }, (_, index) => 300 + index).join(' ')}] /FontDescriptor 21 0 R >>`, 21: descriptor('ArialMT', 32, '') };
    const { telling, doc } = await cut(form(font, { all: '/DR << /Font << /F1 20 0 R >> >>', text: '(Opit)' }));
    expect([telling, said(doc).includes('/LastChar 255')]).toEqual([[], true]);
  });

  test('words are set further apart, and that goes by the code 32', async () => {
    const letters = [...inOrder([HIDDEN, 'Опит']), ...Array.from({ length: 23 }, (_, index) => String.fromCharCode(0x3b1 + index)), ' ', 'б'];
    expect(letters.indexOf(' ') + 1).toBe(32);
    const page = (spacing: number) => `BT /F1 12 Tf ${spacing} Tw 50 700 Td ${codes('Опит тип', letters)} Tj ET`;
    const made = await Promise.all([9, 0].map((spacing) => cut(document([`BT /F1 12 Tf ${codes(HIDDEN, letters)} Tj ET`, page(spacing)], '/F1 20 0 R', ordered(letters)))));
    expect(made.map(({ text }) => text)).toEqual(['Опит тип', 'Опит тип']);
    // There it is the last one, and otherwise one among the others.
    expect(made.map(({ doc }) => /\/LastChar (\d+)/.exec(said(doc))![1])).toEqual(['36', '37']);
  });
});

describe('a font that names an encoding', () => {
  const LETTERS = ['B', 'C', 'V'];
  const written = async (codeOf: (letter: string) => number, more: Objects = {}, says = '') => {
    const write = (text: string) => `BT /F1 12 Tf 50 700 Td <${Array.from(text, (letter) => codeOf(letter).toString(16)).join('')}> Tj ET`;
    const { telling, doc, text, before } = await cut(document([write('B'), write('VC')], '/F1 20 0 R', {
      20: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Own /Encoding /WinAnsiEncoding /FirstChar 33 /LastChar 86 /Widths [${Array.from({ length: 54 }, () => 500).join(' ')}] /FontDescriptor 21 0 R ${says} >>`,
      21: '<< /Type /FontDescriptor /FontName /AAAAAA+Own /Flags 32 /FontBBox [0 0 900 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 22 0 R >>',
      22: stream(trueType(LETTERS, { cmap: lookup(LETTERS.map(codeOf)), post: called(['B', 'C', 'V']) })), ...more,
    }));
    expect([telling, text]).toEqual([[], before]);
    const inside = (stream: PDFObject | undefined) => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString('latin1');
    const fonts = doc.context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream ? [inside(object)] : [])).filter((file) => file.includes('glyf'));
    return { text, page: inside(doc.getPage(1).node.Contents()), font: fonts.at(-1)! };
  };

  test('keeps the codes that its letters have in every document', async () => {
    const { text, page, font } = await written((letter) => letter.charCodeAt(0));
    expect([text, page]).toEqual(['VC', 'BT /F1 12 Tf 50 700 Td <5643> Tj ET']);
    // macOS fits small letters to the dots of a screen by their names.
    expect([font.includes('\x01C\x01V'), font.includes('\x01B')]).toEqual([true, false]);
  });

  test('gives its letters new codes if they are only numbers of this document', async () => {
    const codeOf = (letter: string) => 33 + LETTERS.indexOf(letter);
    const { text, page } = await written(codeOf, { 23: toUnicode(LETTERS, codeOf, 2) }, '/ToUnicode 23 0 R');
    expect([text, page]).toEqual(['VC', 'BT /F1 12 Tf 50 700 Td <2122> Tj ET']);
  });
});

test('the names of the letters stand for what pdf.js reads under them', async () => {
  const encodings = ['StandardEncoding', 'WinAnsiEncoding', 'MacRomanEncoding'];
  const codes = Array.from({ length: 223 }, (_, index) => 33 + index);
  const lists = [...encodings.map((encoding) => codes.map((code) => nameIn(encoding, code))), STANDARD_NAMES.slice(1, 224), Object.keys(IN_TEX)];
  const font = (encoding: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding ${encoding} >>`;
  const contents = lists.map((names, index) => `BT /F${index} 1 Tf 5 700 Td <${codes.filter((_, place) => names[place]).map((code) => code.toString(16)).join('')}> Tj ET`);
  const bytes = document(contents, lists.map((_, index) => `/F${index} ${20 + index} 0 R`).join(' '), Object.fromEntries([
    ...encodings.map((encoding, index) => [20 + index, font(`/${encoding}`)]), ...[3, 4].map((index) => [20 + index, font(`<< /Differences [33 ${lists[index]!.map((name) => `/${name}`).join(' ')}] >>`)]),
  ]));
  const doc = await getDocument({ data: bytes, verbosity: 0 }).promise;
  const read = await Promise.all(lists.map(async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent({ disableNormalization: true });
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
  await doc.loadingTask.destroy();
  expect(read).toEqual(lists.map((names) => names.map((name) => (name ? letterNamed(name) : '')).join('')));
});

// The site reads "�" where a font only counts its letters (`markUnnamed`), and it has to read the same in the new font.
describe('a font does not say all of its letters', () => {
  interface Said {
    flags?: number;
    says?: string;
    /** The code of a letter by its number among them, or else the one that it has everywhere. The space always has that. */
    codeOf?: (index: number) => number;
    /** What the letters are called, for a font with curves of PostScript, or for a list of names. */
    names?: (letter: string, index: number) => string;
    isInside?: boolean;
    /** The letters are drawings, under these names. */
    isDrawn?: boolean;
    table?: string;
  }
  const byNumber = (index: number) => 33 + index;
  const itself = (letter: string) => letter;
  const byCount = (_: string, index: number) => `g${index + 1}`;
  const swash = (letter: string) => (letter === 'C' ? 'Cswash' : letter);

  const [WIN, LIST] = ['/Encoding /WinAnsiEncoding', '/Encoding << LIST >>'];
  const build = (hidden: string, { flags = 4, says = '', codeOf, names, isInside = true, isDrawn, table }: Said): Uint8Array => {
    const letters = inOrder([hidden, 'VC']);
    const codeFor = (letter: string) => (codeOf && letter !== ' ' ? codeOf(letters.indexOf(letter)) : letter.charCodeAt(0));
    const write = (text: string) => `BT /F1 12 Tf 50 700 Td <${Array.from(text, (letter) => codeFor(letter).toString(16)).join('')}> Tj ET`;
    // A letter without a drawing has no name in such a font, and the space would be one.
    if (isDrawn) letters.push(' ');
    const [all, called] = [letters.map(codeFor), letters.map((letter, index) => (letter === ' ' ? 'space' : (names ?? itself)(letter, index)))];
    const isCff = names !== undefined && isInside;
    const list = `/Differences [${all.map((code, index) => `${code} /${called[index]}`).join(' ')}]`;
    const widths = Array.from({ length: 256 }, (_, code) => (code === 32 ? 250 : all.includes(code) ? advanceOf(letters[all.indexOf(code)]!) : 0));
    const meanings = toUnicode([...new Set([...letters, ' '])].filter((letter) => table?.includes(letter)), codeFor, 2);
    // Programs that write their letters like this say nothing else of the font.
    if (isDrawn) return document([write(hidden), write('V C')], '/F1 20 0 R', {
      20: `<< /Type /Font /Subtype /Type3 /FontMatrix [0.001 0 0 0.001 0 0] /FontBBox [0 0 900 800] ${LIST.replace('LIST', list)} /FirstChar 0 /LastChar 255 /Widths [${widths.join(' ')}] ${table === undefined ? '' : '/ToUnicode 23 0 R'} /CharProcs << ${called.map((one, index) => `/${one} ${30 + index} 0 R`).join(' ')} >> >>`,
      23: meanings,
      ...Object.fromEntries(letters.map((letter, index) => [30 + index, stream(`${advanceOf(letter)} 0 d0 0 0 ${sizeOf(letter).join(' ')} re f`)])),
    });
    return document([write(hidden), write('V C')], '/F1 20 0 R', {
      20: `<< /Type /Font /Subtype /${isCff ? 'Type1' : 'TrueType'} /BaseFont /ABCDEF+Own ${says.replace('LIST', list)} /FirstChar 0 /LastChar 255 /Widths [${widths.join(' ')}] /FontDescriptor 21 0 R ${table === undefined ? '' : '/ToUnicode 23 0 R'} >>`,
      21: descriptor('ABCDEF+Own', flags, `/FontFile${isCff ? 3 : 2} 22 0 R`),
      22: isCff ? stream(cff(letters, { names: called, codes: all }), '/Subtype /Type1C') : stream(trueType(letters, { cmap: lookup(all) })),
      23: meanings,
    });
  };
  /** The page that stays, alone in a file. */
  const alone = async (doc: PDFDocument) => {
    const made = await PDFDocument.create({ updateMetadata: false });
    for (const page of await made.copyPages(doc, [1])) made.addPage(page);
    return made.save();
  };

  const STAYS = 'the font stays as it is';
  test.each<[string, Said, before: string, after: string]>([
    ['TrueType: an encoding', { flags: 32, says: WIN }, 'V C', 'V C'],
    ['TrueType: an encoding, but the codes only count the letters', { flags: 32, says: WIN, codeOf: byNumber }, '# $', STAYS],
    ['TrueType: an encoding, but the table says something else, and lacks a letter', { flags: 32, says: WIN, codeOf: (index) => 50 + index, table: 'BeV' }, 'V 5', STAYS],
    ['TrueType: codes that letters have everywhere', {}, 'V C', STAYS],
    ['TrueType: codes that only count the letters', { codeOf: byNumber }, '� �', '� �'],
    ['TrueType: the same in a font that says it has the usual letters', { flags: 32, codeOf: byNumber }, '� �', '� �'],
    ['TrueType: an encoding and a list of names in a font that says it has signs of its own', { flags: 36, says: '/Encoding << /BaseEncoding /WinAnsiEncoding LIST >>', codeOf: byNumber, names: itself, isInside: false, table: 'BeVCx ' }, 'V C', 'V C'],
    ['TrueType: names that only count the letters, by which they have to be looked up', { flags: 32, says: LIST, names: byCount, isInside: false, table: 'BeVCx ' }, 'V C', STAYS],
    ['CFF: names that are words', { names: itself }, 'V C', 'V C'],
    ['CFF: names that only count the letters, and codes that letters have everywhere', { names: byCount }, 'V C', STAYS],
    ['CFF: the same names in a list', { says: LIST, names: byCount }, 'V C', STAYS],
    ['CFF: names and codes that only count the letters', { names: byCount, codeOf: byNumber }, '� �', '� �'],
    ['CFF: a name that nobody knows', { names: swash }, 'V C', STAYS],
    ['CFF: the same name in a list', { says: LIST, names: swash }, 'V C', STAYS],
    ['CFF: a table that lacks a letter, and a list that names it', { says: LIST, names: itself, table: 'BeVx ' }, 'V C', 'V C'],
    // Otherwise the number of the letter would be read.
    ['CFF: a table that lacks a letter, and nobody asks for its name', { names: itself, codeOf: byNumber, table: 'BeVx ' }, 'V �', 'V �'],
    ['CFF: a table that lacks the space', { names: itself, codeOf: byNumber, table: 'BeVCx' }, 'V C', STAYS],
    ['drawings: names that are words, of which some are known only to readers', { isDrawn: true, names: (letter) => (letter === 'C' ? 'afii10846' : letter) }, 'V ә', 'V ә'],
    ['drawings: names that only count the letters, and codes that letters have everywhere', { isDrawn: true, names: byCount }, 'V C', STAYS],
    ['drawings: names and codes that only count the letters', { isDrawn: true, names: byCount, codeOf: byNumber }, '� �', '� �'],
    ['drawings: a table that lacks a letter, and nobody asks for its name', { isDrawn: true, names: itself, codeOf: byNumber, table: 'BeVx ' }, 'V �', 'V �'],
  ])('%s', async (_, own, before, after) => {
    const [one, other] = await Promise.all(['Be', 'xB'].map((hidden) => cut(build(hidden, own))));
    const stays = after === STAYS;
    expect([one!.before, one!.text, one!.telling]).toEqual([before, stays ? before : after, stays ? [1] : []]);
    if (!stays) expect(await alone(other!.doc)).toEqual(await alone(one!.doc));
  });
});

/** What the font for a page says itself of its letters, in the order of their codes. */
const table = (doc: PDFDocument, page: number) => {
  const fonts = doc.getPage(page).node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
  const meanings = meaningsIn(fonts.lookup(fonts.keys()[0]!, PDFDict));
  return Array.from({ length: 256 }, (_, code) => meanings?.(code) ?? '').join('');
};

// Other programs than this site do not look whether there is anything to see of a letter.
describe('a font does not say of its space that it is one', () => {
  const [letters, widths] = [['B', ' ', 'V', 'C'], (all: string[]) => all.map(advanceOf).join(' ')];
  const pages = (bytes: 1 | 2) => ['01', '03020401'].map((codes) => `BT /F1 12 Tf 50 700 Td <${codes.replace(/../g, (code) => code.padStart(bytes * 2, '0'))}> Tj ET`);
  const saying = (...codes: number[]) => toUnicode(codes.map((code) => letters[code - 1]!), (letter) => letters.indexOf(letter) + 1, 2);
  const simple = (subtype: string, file: string, more: Objects): Uint8Array => document(pages(1), '/F1 20 0 R', {
    20: `<< /Type /Font /Subtype /${subtype} /BaseFont /ABCDEF+Own /FirstChar 1 /LastChar 4 /Widths [${widths(letters)}] /FontDescriptor 21 0 R /ToUnicode 23 0 R >>`,
    21: descriptor('ABCDEF+Own', 4, `/${file} 22 0 R`), 23: saying(1, 3, 4), ...more,
  });
  const wide = (subtype: string, file: string, more: Objects): Uint8Array => document(pages(2), '/F1 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Own /Encoding /Identity-H /DescendantFonts [24 0 R] /ToUnicode 23 0 R >>',
    24: `<< /Type /Font /Subtype /${subtype} /BaseFont /ABCDEF+Own /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 21 0 R /W [1 [${widths(letters)}]] >>`,
    21: descriptor('ABCDEF+Own', 4, `/${file} 22 0 R`), 23: saying(1, 3, 4), ...more,
  });
  const names = ['B', 'g2', 'V', 'C'];
  const shape = (letter: string) => [...numbers(0, advanceOf(letter)), 13, ...(letter === ' ' ? [] : [...numbers(...sizeOf(letter)), 5, 9]), 14];
  const old = type1(Object.fromEntries(letters.map((letter, index) => [names[index], shape(letter)])), { codes: Object.fromEntries(names.map((name, index) => [name, index + 1])) });

  test.each<[string, Uint8Array]>([
    ['TrueType', simple('TrueType', 'FontFile2', { 22: stream(trueType(letters, { cmap: lookup([1, 2, 3, 4]) })) })],
    ['CFF', simple('Type1', 'FontFile3', { 22: stream(cff(letters, { names, codes: [1, 2, 3, 4] }), '/Subtype /Type1C') })],
    ['Type 1', simple('Type1', 'FontFile', { 22: stream(old.bytes, old.lengths) })],
    ['two bytes, TrueType', wide('CIDFontType2', 'FontFile2', { 22: stream(trueType(letters)) })],
    ['two bytes, CFF', wide('CIDFontType0', 'FontFile3', { 22: stream(cff(letters, { cids: [1, 2, 3, 4] }), '/Subtype /CIDFontType0C') })],
  ])('the new font does: %s', async (_, bytes) => {
    const { telling, before, text, doc } = await cut(bytes);
    expect([telling, before, text, table(doc, 1)]).toEqual([[], 'V CB', 'V CB', 'V CB']);
  });
});

// Chrome never asks for the names of drawings. Without a table it takes the codes for the letters, and those of the new font are others.
describe('a font of drawings says in a table which letters it has', () => {
  const drawn = (third: string): Objects => ({
    20: `<< /Type /Font /Subtype /Type3 /FontMatrix [0.001 0 0 0.001 0 0] /FontBBox [0 0 900 800] /Encoding << /Differences [32 /space 65 /A /B /${third}] >>
/FirstChar 0 /LastChar 67 /Widths [${Array.from({ length: 68 }, () => 500).join(' ')}] /CharProcs << /space 30 0 R /A 31 0 R /B 31 0 R /${third} 31 0 R >> >>`,
    30: stream('500 0 d0'), 31: stream('500 0 d0 0 0 400 400 re f'),
  });
  const pages = ['(A)', '(BC B)'].map((text) => `BT /F1 12 Tf 50 700 Td ${text} Tj ET`);

  test.each<[string, string, text: string, table: string]>([
    ['if all of their names are known', 'C', 'BC B', 'BC '],
    // Other readers do not ask for the names either then.
    ['but not if readers may know more of them', 'afii10846', 'Bә B', ''],
  ])('%s', async (_, third, text, says) => {
    const { telling, before, text: after, doc } = await cut(document(pages, '/F1 20 0 R', drawn(third)));
    expect([telling, before, after, table(doc, 1)]).toEqual([[], text, text, says]);
  });
});

/** Of a letter whose name nobody knows readers take the code for the letter. So its new code must not be that of another one. */
describe('a name that nobody knows is not read as the letter of its new code', () => {
  const MANY = Array.from({ length: 100 }, (_, index) => `uni0${(0x410 + index).toString(16).toUpperCase()}`);
  const list = (names: Record<number, string>, more = '') => `/Encoding << ${more} /Differences [${Object.entries(names).map(([code, name]) => `${code} /${name}`).join(' ')}] >>`;
  const widths = (codes: number[]) => `/FirstChar 0 /LastChar 255 /Widths [${Array.from({ length: 256 }, (_, code) => (codes.includes(code) ? 500 : 0)).join(' ')}]`;
  const curved = (names: Record<number, string>, encoding: string, flags: number): Objects => ({
    20: `<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+Own ${encoding} ${widths(Object.keys(names).map(Number))} /FontDescriptor 21 0 R >>`,
    21: descriptor('ABCDEF+Own', flags, '/FontFile3 22 0 R'),
    22: stream(cff(Object.keys(names), { names: Object.values(names), codes: Object.keys(names).map(Number) }), '/Subtype /Type1C'),
  });
  const drawn = (names: Record<number, string>): Objects => ({
    20: `<< /Type /Font /Subtype /Type3 /FontMatrix [0.001 0 0 0.001 0 0] /FontBBox [0 0 900 800] ${list(names)} ${widths(Object.keys(names).map(Number))} /CharProcs << ${Object.values(names).map((name) => `/${name} 30 0 R`).join(' ')} >> >>`,
    30: stream('500 0 d0 0 0 400 400 re f'),
  });

  test.each<[what: string, font: Objects, codes: number[], text: string, name: string]>([
    // Its own code would say that it is a space.
    ['the code of a space', curved({ 66: 'B', 32: 'swash', 86: 'V' }, list({ 66: 'B', 32: 'swash', 86: 'V' }), 4), [86, 32, 86], 'V�V', 'swash'],
    ['among drawings', drawn({ 66: 'B', 32: 'swash', 86: 'V' }), [86, 32, 86], 'V�V', 'swash'],
    ['beside codes that stay', curved({ 66: 'B', 200: 'swash', 86: 'V' }, list({ 200: 'swash' }, '/BaseEncoding /WinAnsiEncoding'), 32), [86, 200, 86], 'V�V', 'swash'],
    ['beside more letters than most codes', drawn({ 5: 'g5', ...Object.fromEntries(MANY.map((name, index) => [128 + index, name])), 66: 'B' }), [5, ...MANY.map((_, index) => 128 + index)],
      `�${MANY.map((name) => letterNamed(name)).join('')}`, 'uni0410'],
  ])('%s', async (_, font, codes, text, name) => {
    const write = (all: number[]) => `BT /F1 1 Tf 50 700 Td <${Buffer.from(all).toString('hex')}> Tj ET`;
    const made = await cut(document([write([66]), write(codes)], '/F1 20 0 R', font));
    expect([made.telling, made.before, made.text]).toEqual([[], text, text]);
    // A reader that knows more names than this one still finds it.
    expect(said(made.doc)).toContain(`/${name}`);
  });

  const SIGNS = { 1: 'floorleft', 2: 'x', 3: 'epsilon1', 4: 'oneoldstyle' };
  test.each<[string, Objects]>([
    ['in the font file', curved(SIGNS, '', 4)],
    ['in the encoding', curved(SIGNS, list(SIGNS), 4)],
    ['of drawings', drawn(SIGNS)],
  ])('but what TeX calls its signs has a meaning, and the new font has a table of these for every reader: names %s', async (_, font) => {
    const { telling, before, text, doc } = await cut(document(['BT /F1 1 Tf 50 700 Td <02> Tj ET', 'BT /F1 1 Tf 50 700 Td <01020304> Tj ET'], '/F1 20 0 R', font));
    expect([telling, before, text, [...table(doc, 1)].sort()]).toEqual([[], '⌊xϵ1', '⌊xϵ1', [...'⌊xϵ1'].sort()]);
  });
});

describe('a font that is not in the file', () => {
  const write = (shown: string) => PROGRAMS['Distiller with a font left out']!([HIDDEN, shown]);

  // The digits are all as wide as one another in most fonts, and in this one any sign is as wide as itself.
  test('letters of one width do not turn it into a typewriter', async () => {
    const { telling, text } = await cut(write('11'));
    expect([telling, text]).toEqual([[], '11']);
  });

  test('one that everybody has needs no widths, and only its list of names tells', async () => {
    const { telling, text, doc } = await cut(document([1, 3].map((code) => `BT /F1 12 Tf 50 700 Td <0${code}0${code + 1}> Tj ET`), '/F1 20 0 R', {
      20: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /Differences [1 /G /H /e /y] >> >>',
    }));
    expect([telling, text, said(doc).match(/Differences.*?\]/)?.[0]]).toEqual([[], 'ey', 'Differences [ 33 /e 34 /y ]']);
  });

  test.each([
    ['a letter has a name that nobody knows here', '/afii10032', '/afii99999'],
    ['it says that it is only a part', 'TimesNewRomanPSMT', 'ABCDEF+TimesRoman'],
  ])('it stays if %s', async (_, one, other) => {
    const bytes = Buffer.from(Buffer.from(write('Опит')).toString('latin1').replaceAll(one, other), 'latin1');
    expect((await cut(Uint8Array.from(bytes))).telling).toEqual([1]);
  });
});

/** Two bytes for each letter, which is its number in the font. The font has these outlines, and the page shows these of them. */
async function numbered(glyphs: Uint8Array[], codes: number[], more = '', objects: Objects = {}) {
  const hex = codes.map((code) => code.toString(16).padStart(4, '0')).join('');
  return cut(document(['BT /F1 12 Tf 50 700 Td <0001> Tj ET', `BT /F1 12 Tf 50 700 Td <${hex}> Tj ET`], '/F1 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /Own /Encoding /Identity-H /DescendantFonts [21 0 R] >>',
    21: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Own /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 22 0 R /W [1 3 500] ${more} >>`,
    22: '<< /Type /FontDescriptor /FontName /Own /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 23 0 R >>',
    23: stream(fontFile(outlines(glyphs, glyphs.map((_, index) => 500 + index)))),
    ...objects,
  }));
}
/** Puts a letter together from others, each moved a little. */
const together = (...parts: number[]) => join(words(-1, 0, 0, 900, 900), ...parts.map((part, index) => words(index < parts.length - 1 ? 0x23 : 0x03, part, index * 10, index * 20)));

describe('letters with two bytes', () => {
  const plain = ['A', 'B', 'C', 'D', 'E'].map((letter) => box(sizeOf(letter)));

  test('a letter that is put together from others brings them along', async () => {
    const { telling, text } = await numbered([...plain, together(3, 6), together(4, 2)], [5, 5, 4]);
    // What the file does not say stays unknown, and is not made up from the new numbers.
    expect([telling, text]).toEqual([[], '\ufffd\ufffd\ufffd']);
  });

  test('a list says which letter of the font each number is', async () => {
    const list = Uint8Array.from([0, 0, 0, 1, 0, 2, 0, 4]);
    const { telling, doc } = await numbered(plain, [3, 1, 9], '/CIDToGIDMap 30 0 R', { 30: stream(list) });
    expect(telling).toEqual([]);
    // The last one is not in the font. It has a number behind all others.
    expect(said(doc)).toMatch(/\/W \[ 1 \[ 500 500 1000 \] \]/);
  });

  test('without a table the codes can be the letters themselves, if the list has nothing under the first numbers', async () => {
    const [list, codes] = [new Uint8Array(140), Array.from('DB', (letter) => letter.charCodeAt(0))];
    for (const [index, code] of Array.from('ABCDE', (letter) => letter.charCodeAt(0)).entries()) list[code * 2 + 1] = index;
    const { telling, text, before } = await numbered(plain, codes, '/CIDToGIDMap 30 0 R', { 30: stream(list) });
    expect([telling, text, before]).toEqual([[1], 'DB', 'DB']);
  });

  test('it is written from top to bottom', async () => {
    const vertical = { 20: '<< /Type /Font /Subtype /Type0 /BaseFont /Own /Encoding /Identity-V /DescendantFonts [21 0 R] >>' };
    const { telling, doc } = await numbered(plain, [4, 2], '/DW2 [900 -700] /W2 [2 [-600 250 800]]', vertical);
    expect(telling).toEqual([]);
    expect(said(doc)).toMatch(/\/W2 \[ 1 \[ -700 500 900 -600 250 800 \] \]/);
  });
});

test.each<[string, string, Objects?]>([
  ['the font is damaged', '', { 22: stream('no font') }],
  ['only a number in the name says which letter it is', '/Encoding << /Type /Encoding /Differences [1 /G41 /G42 /G43 /G44 /G45 /G46] >>', { 23: stream('') }],
  ['one page has it under a name that stands for another font on a second page', '', {
    5: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 25 0 R >> >> >>', 7: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 20 0 R >> >> >>',
    25: ordered(['a', 'b'])[20]!,
  }],
])('a font stays as it was, and the page with it is named: %s', async (_, says, objects = {}) => {
  const letters = inOrder([HIDDEN]);
  const text = `BT /F1 12 Tf 50 700 Td ${codes('тр', letters)} Tj ET`;
  const bytes = document([`BT /F1 12 Tf 50 700 Td ${codes(HIDDEN, letters)} Tj ET`, text, text], '/F1 20 0 R', { ...ordered(letters, says), ...objects });
  const doc = await PDFDocument.load(bytes);
  const before = said(doc);
  expect(await cutFonts(doc, [1, 2])).toContain(2);
  expect(said(doc)).toBe(before);
});

test.each<[string, string, Objects]>([
  ['leads to itself', '/X 30 0 R', { 30: stream('BT /F1 12 Tf <0506> Tj ET /X Do', `${DRAWING} /Resources << /Font << /F1 20 0 R >> /XObject << /X 30 0 R >> >>`) }],
  // pdf.js does not find it there, and other readers do.
  ['has one that is only in the list of the page', '/X 30 0 R /Y 31 0 R', {
    30: stream('/Y Do', `${DRAWING} /Resources << >>`), 31: stream('BT /F1 12 Tf <0506> Tj ET', `${DRAWING} /Resources << /Font << /F1 20 0 R >> >>`),
  }],
])('a drawing %s, and the font in it is cut', async (_, drawings, objects) => {
  const letters = inOrder([HIDDEN]);
  const doc = await PDFDocument.load(document(['', '/X Do'], `>> /XObject << ${drawings} >> /Font <<`, { ...ordered(letters), ...objects }));
  expect(await cutFonts(doc, [1])).toEqual([]);
  expect(said(doc)).toContain(`/Widths [ ${[5, 6].map((code) => advanceOf(letters[code - 1]!)).join(' ')} ]`);
});

test.each([
  ['the font has no list of its own', ''],
  // pdf.js does not look in the one of the page then, and other readers may.
  ['its list does not have it', '/Resources << >>'],
])('a letter that is a drawing writes with a font of the page, and the page with that is named: %s', async (_, resources) => {
  const letters = inOrder([HIDDEN]);
  const { telling, doc } = await cut(document([`BT /F1 12 Tf ${codes(HIDDEN, letters)} Tj ET`, 'BT /F2 12 Tf 50 700 Td <01> Tj ET'], '/F1 20 0 R /F2 30 0 R', {
    ...ordered(letters),
    30: `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 0 0] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 1 /LastChar 1 /Widths [1000] /Encoding << /Type /Encoding /Differences [1 /a] >> /CharProcs << /a 31 0 R >> ${resources} >>`,
    31: stream(`1000 0 d0 BT /F1 1000 Tf ${codes('т', letters)} Tj ET`),
  }));
  expect(said(doc)).toContain(`/Widths [ ${letters.map(advanceOf).join(' ')} ]`);
  expect(telling).toEqual([1]);
});

test('only the pages that have such a font are named, and only if a page that goes has it too', async () => {
  const letters = inOrder([HIDDEN]);
  const text = `BT /F1 12 Tf 50 700 Td ${codes('тр', letters)} Tj ET`;
  const bytes = document([text, text, 'BT /F2 12 Tf 50 700 Td (Plain) Tj ET'], '/F1 20 0 R /F2 26 0 R', {
    ...ordered(letters, '', { 22: stream('no font') }), 26: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  });
  const among = async (kept: number[]) => cutFonts(await PDFDocument.load(bytes), kept);
  expect([await among([1, 2]), await among([2]), await among([0, 1]), await among([0, 1, 2])]).toEqual([[1], [], [], []]);
});

test('what a font counts over its letters is counted anew', () => {
  const letters = ['i', 'W', 'm'];
  const font = new TrueType(trueType(letters));
  const [width, height] = sizeOf('m');
  const made = new TrueType(font.with([3]).bytes);
  const table = (tag: string) => (made as unknown as { table(tag: string): DataView }).table(tag);
  expect(made.boxes()[0]).toEqual([50, 0, 50 + width, height]);
  expect([4, 6, 8].map((at) => table('maxp').getUint16(at))).toEqual([2, 4, 1]);
  expect([10, 34].map((at) => table('hhea').getUint16(at))).toEqual([advanceOf('m'), 2]);
  // When it was made, and when it was changed.
  expect([20, 24, 28, 32].map((at) => table('head').getUint32(at))).toEqual([0, 0, 0, 0]);
});

// The Mac's own viewer takes a 0 there for no number at all, and finds nothing in any text that is written with such a font.
test('the file of a font does not say that its letters begin right at the line', () => {
  const [width, height] = sizeOf('a');
  const letter = { id: 1, name: 'a', cid: 0 };
  const outline = [...numbers(50, 600), 13, ...numbers(width), 6, ...numbers(height), 7, ...numbers(-width), 6, 9, 14];
  const inPostScript = new Type1(type1({ a: outline }).bytes).with([letter], { title: 'Own', codes: [33] });
  const compact = new Cff(cff(['a'], { names: ['a'] })).with([letter], { title: 'Own', codes: [33] });
  expect(/\/FontBBox .*\}/.exec(Buffer.from(inPostScript.bytes).toString('latin1'))?.[0]).toBe(`/FontBBox {50 -1 ${50 + width} ${height}}`);
  expect((new Cff(compact.bytes) as unknown as { top: Map<number, { values: number[] }> }).top.get(5)!.values).toEqual([50, -1, 50 + width, height]);
  // Where the letters are in truth, for all that goes by it.
  expect([inPostScript.box, compact.box]).toEqual([[50, 0, 50 + width, height], [50, 0, 50 + width, height]]);
});

test.each<[string, (font: Buffer) => number]>([
  // It comes with the numbers of "a" and "b" behind it.
  ['the kind of the list of letters', (font) => font.indexOf(Uint8Array.of(0, 0, 66, 0, 67))],
  ['how many bytes the numbers in a list have', () => 6],
])('a font with damage in %s is given up, and not read on and on', (_, find) => {
  const font = Buffer.from(cff(['a', 'b'], { names: ['a', 'b'] }));
  expect(new Cff(font).names).toEqual(['.notdef', 'a', 'b']);
  font[find(font)] = 200;
  expect(() => new Cff(font)).toThrow('of this font is damaged');
});

test('a letter of a Type 1 font brings along what it is put together from, and the pieces that it calls', () => {
  const box = (...size: number[]) => [...numbers(0, 500), 13, ...numbers(size[0]!), 6, ...numbers(size[1]!), 7, 9, 14];
  // The fifth piece goes on with the one whose number is ahead of it, by way of a program that every font of this kind has.
  const pieces = [[11], [11], [11], [11], [...numbers(1, 3), 12, 16, 12, 17, 10, 11], [...numbers(0, 20), 1, 11], [...numbers(0, 30), 1, 11]];
  const font = new Type1(type1({
    A: [...numbers(0, 600), 13, ...numbers(5, 4), 10, ...numbers(400), 6, ...numbers(700), 7, 9, 14], acute: box(100, 50), B: box(900, 900),
    // The accent goes 150 to the side and 700 up.
    Aacute: [...numbers(0, 600), 13, ...numbers(0, 150, 700, 65, 194), 12, 6],
  }, { pieces }).bytes);
  const { bytes, box: all, lengths } = font.with([{ id: font.names.indexOf('Aacute'), name: 'g33', cid: 0 }], { title: 'Own', codes: [33] });
  const made = new Type1(bytes);
  expect([made.names, [...made.encoding()], all]).toEqual([['.notdef', 'g33', 'A', 'acute'], [[33, 1]], [0, 0, 400, 750]]);
  expect(made.boxes()[1]).toEqual(all);
  expect(lengths.reduce((sum, length) => sum + length)).toBe(bytes.length);
  // The sixth piece is needed. The seventh is not, and the list ends before it.
  expect((made as unknown as { pieces: unknown[] }).pieces).toHaveLength(6);
});
