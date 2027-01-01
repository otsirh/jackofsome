import { STANDARD_NAMES } from '../src/fonts/encodings.ts';
import { advanceOf, descriptor, document, hex, inOrder, join, latin, long, packed, sizeOf, toUnicode, words, type Program } from './fonts.ts';

/** In the lists of a font: every number takes five bytes, so that the places are known before they are written. */
const entry = (operator: number[], ...values: number[]) => join(...values.map((value) => join([29], long(value))), operator);
/** In the outline of a letter. */
const numbers = (...values: number[]) => join(...values.map((value) => join([28], words(value))));

/** Parts one after another, with the places where they begin in front. */
function list(items: Uint8Array[]): Uint8Array {
  const starts = [...items, []].map((_, index) => items.slice(0, index).reduce((sum, { length }) => sum + length, 1));
  return items.length === 0 ? words(0) : join(words(items.length), [4], ...starts.map(long), ...items);
}

const [HMOVETO, HLINETO, CALL, CALL_GLOBAL, RETURN, END] = [22, 6, 10, 29, 11, 14];
/** What the widths in the outlines are counted from. */
const USUAL_WIDTH = 400;
/** A box. How it begins and how it ends is written once for all letters: the first parts of their own are called by -107. */
const outline = (advance: number, [width, height]: [number, number]) => join(
  numbers(advance - USUAL_WIDTH, -107), [CALL], numbers(width, height, -width), [HLINETO], numbers(-107), [CALL_GLOBAL],
);

/**
 * A font with these letters from number 1 on, in the compact form that fonts with curves of PostScript have in a PDF. Its letters
 * have names, and maybe codes, or only numbers, if it has more of them than names are good for.
 */
export function cff(letters: string[], { names = [], codes = [], cids }: { names?: string[]; codes?: number[]; cids?: number[] }): Uint8Array {
  const outlines = [outline(600, [500, 700]), ...letters.map((letter) => (letter === ' ' ? join(numbers(advanceOf(letter) - USUAL_WIDTH), [END]) : outline(advanceOf(letter), sizeOf(letter))))];
  const own = cids ? ['Adobe', 'Identity'] : names.filter((name) => !STANDARD_NAMES.includes(name));
  const numberOf = (name: string) => (STANDARD_NAMES.includes(name) ? STANDARD_NAMES.indexOf(name) + 1 : 391 + own.indexOf(name));

  const write = ([, charset = 0, encoding = 0, shapes = 0, belongs = 0, parts = 0, widths = 0]: number[]): Uint8Array[] => {
    const box = entry([5], 0, 0, 900, 800);
    const shared = entry([18], 12, widths);
    const top = cids
      ? join(entry([12, 30], 391, 392, 0), box, entry([15], charset), entry([17], shapes), entry([12, 34], 65535), entry([12, 37], belongs), entry([12, 36], parts))
      : join(box, entry([15], charset), entry([16], encoding), entry([17], shapes), shared);
    return [
      join([1, 0, 4, 4], list([latin('Own')]), list([top]), list(own.map(latin)), list([Uint8Array.of(END)])),
      join([0], words(...(cids ?? names.map(numberOf)))),
      join([0, codes.length], codes),
      list(outlines),
      // All letters belong to the one part that there is.
      cids ? new Uint8Array(1 + outlines.length) : new Uint8Array(),
      cids ? list([shared]) : new Uint8Array(),
      join(entry([21], USUAL_WIDTH), entry([19], 12), list([join(numbers(50), [HMOVETO, RETURN])])),
    ];
  };
  const sizes = write([]).map(({ length }) => length);
  return join(...write(sizes.map((_, index) => sizes.slice(0, index).reduce((sum, size) => sum + size, 0))));
}

const nameOf = (letter: string) => STANDARD_NAMES.find((name) => name === letter) ?? `uni${hex(letter.codePointAt(0)!, 4).toUpperCase()}`;

/** One byte for each letter, by the order in which they come up. Only the font itself says which code is which letter. */
const quartz: Program = (texts) => {
  const letters = inOrder(texts);
  const codeOf = (letter: string) => 33 + letters.indexOf(letter);
  return document(texts.map((text) => `BT 12 0 0 12 72 720 Tm /TT1 1 Tf <${Array.from(text, (letter) => hex(codeOf(letter), 2)).join('')}> Tj ET`), '/TT1 20 0 R', {
    20: `<< /Type /Font /Subtype /Type1 /BaseFont /AAAAAB+SFPro /FontDescriptor 21 0 R /ToUnicode 23 0 R /FirstChar 33 /LastChar ${32 + letters.length} /Widths [${letters.map(advanceOf).join(' ')}] >>`,
    21: descriptor('AAAAAB+SFPro', 4, '/FontFile3 22 0 R'),
    22: packed(cff(letters, { names: letters.map(nameOf), codes: letters.map(codeOf) }), '/Subtype /Type1C'),
    23: toUnicode(letters, codeOf, 2),
  });
};

/** One byte for each letter, its code in the font that it comes from. What it says of the font is counted over its letters. */
const ghostscript: Program = (texts) => {
  const letters = inOrder(texts).sort();
  const codeOf = (letter: string) => (letter < '\x7f' ? letter.charCodeAt(0) : letter.charCodeAt(0) - 0x350);
  const [width, height] = [0, 1].map((side) => Math.max(...letters.map((letter) => sizeOf(letter)[side]!)));
  const codes = letters.map(codeOf);
  const all = Array.from({ length: Math.max(...codes) - Math.min(...codes) + 1 }, (_, index) => letters[codes.indexOf(Math.min(...codes) + index)]);
  return document(texts.map((text) => `q 0.1 0 0 0.1 0 0 cm\nBT /R7 120 Tf 1 0 0 1 720 7200 Tm <${Array.from(text, (letter) => hex(codeOf(letter), 2)).join('')}>Tj ET Q`), '/R7 20 0 R', {
    20: `<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+NimbusSans /FontDescriptor 21 0 R /FirstChar ${Math.min(...codes)} /LastChar ${Math.max(...codes)} /Widths [${all.map((letter) => (letter ? advanceOf(letter) : 0)).join(' ')}]
/Encoding << /Type /Encoding /Differences [${letters.map((letter) => `${codeOf(letter)} /${nameOf(letter)}`).join(' ')}] >> >>`,
    21: `<< /Type /FontDescriptor /FontName /ABCDEF+NimbusSans /FontBBox [50 0 ${50 + width!} ${height}] /Flags 4 /Ascent ${height} /CapHeight ${height} /Descent 0 /ItalicAngle 0 /StemV ${Math.round((50 + width!) * 0.15)}
/MissingWidth 600 /CharSet (${letters.map((letter) => `/${nameOf(letter)}`).join('')}) /FontFile3 22 0 R >>`,
    22: packed(cff(letters, { names: letters.map(nameOf), codes }), '/Subtype /Type1C'),
  });
};

/** Two bytes for each letter: a number in the font. */
const numbered = (texts: string[], ordering: string, numberOf: (letter: string) => number): Uint8Array => {
  const letters = inOrder(texts).sort((one, other) => numberOf(one) - numberOf(other));
  return document(texts.map((text) => `BT /f-0-0 11 Tf 70 758 Td <${Array.from(text, (letter) => hex(numberOf(letter), 4)).join('')}>Tj ET`), '/f-0-0 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+SourceHan /Encoding /Identity-H /DescendantFonts [21 0 R] /ToUnicode 24 0 R >>',
    21: `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /ABCDEF+SourceHan /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 0 >> /FontDescriptor 22 0 R
/W [${letters.map((letter) => `${numberOf(letter)} [${advanceOf(letter)}]`).join(' ')}] >>`,
    22: descriptor('ABCDEF+SourceHan', 4, '/FontFile3 23 0 R'),
    23: packed(cff(letters, { cids: letters.map(numberOf) }), '/Subtype /CIDFontType0C'),
    24: toUnicode(letters, numberOf, 4),
  });
};

export const CFF_PROGRAMS: Record<string, Program> = {
  'macOS with an OpenType font': quartz,
  Ghostscript: ghostscript,
  'cairo with an OpenType font': (texts) => numbered(texts, 'Identity', (letter) => inOrder(texts).indexOf(letter) + 1),
  // There every letter has a number of its own, in any document.
  'InDesign with a Japanese font': (texts) => numbered(texts, 'Japan1', (letter) => letter.charCodeAt(0)),
};
