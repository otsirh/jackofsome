import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { nameOfLetter } from '../src/fonts/encodings.ts';

/**
 * Documents the way programs write them that put only the letters of a document into its fonts. Every letter is a box of a size
 * of its own, so that no two look the same.
 */
export const sizeOf = (letter: string): [width: number, height: number] => {
  const code = letter.codePointAt(0)!;
  return letter === ' ' ? [0, 0] : [200 + (code % 37) * 10, 300 + (code % 41) * 10];
};
export const advanceOf = (letter: string): number => (letter === ' ' ? 250 : sizeOf(letter)[0] + 100);

/** The letters of a document in the order in which they come up. */
export const inOrder = (texts: string[]): string[] => [...new Set(texts.join(''))];

export const join = (...parts: (Uint8Array | number[])[]): Uint8Array => new Uint8Array(Buffer.concat(parts.map((part) => Uint8Array.from(part))));
/** Numbers of two bytes each. */
export const words = (...values: number[]): Uint8Array => Uint8Array.from(values.flatMap((value) => [(value >> 8) & 0xff, value & 0xff]));
export const long = (value: number): Uint8Array => words(value >>> 16, value);
export const latin = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'latin1'));

/** A box with TrueType outlines: one contour of four points. */
export const box = ([width, height]: [number, number]): Uint8Array =>
  join(words(1, 50, 0, 50 + width, height, 3, 0), [1, 1, 1, 1], words(50, 0, width, 0, 0, height, 0, -height), [0, 0]);

/** A font file of this kind from its tables. Nobody checks the sums. */
export function fontFile(tables: Record<string, Uint8Array>): Uint8Array {
  const entries = Object.entries(tables).sort(([one], [other]) => (one < other ? -1 : 1));
  let at = 12 + entries.length * 16;
  const list = entries.map(([tag, table]) => {
    const entry = join(latin(tag), long(0), long(at), long(table.length));
    at += (table.length + 3) & ~3;
    return entry;
  });
  const padded = entries.map(([, table]) => join(table, new Uint8Array(-table.length & 3)));
  return join(long(0x10000), words(entries.length, 128, 3, entries.length * 16 - 128), ...list, ...padded);
}

/** The tables of a font with these outlines, of which the first one is shown for a letter that is not there. */
export function outlines(glyphs: Uint8Array[], advances: number[]): Record<string, Uint8Array> {
  const starts = glyphs.map((_, index) => glyphs.slice(0, index).reduce((sum, { length }) => sum + length, 0));
  return {
    // The box around all letters, and when the font was made.
    head: join(long(0x10000), long(0), long(0), long(0x5f0f3cf5), words(0, 1000), long(0), long(1), long(0), long(2), words(0, 0, 900, 800, 0, 8, 2, 1, 0)),
    hhea: words(1, 0, 800, -200, 0, Math.max(...advances), 0, 0, 900, 1, 0, 0, 0, 0, 0, 0, 0, advances.length),
    maxp: words(1, 0, glyphs.length, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0),
    hmtx: join(...advances.map((advance) => words(advance, 50))),
    loca: join(...[...starts, glyphs.reduce((sum, { length }) => sum + length, 0)].map(long)),
    glyf: join(...glyphs),
  };
}

/** A font with these letters from number 1 on. */
export const trueType = (letters: string[], more: Record<string, Uint8Array> = {}): Uint8Array =>
  fontFile({ ...outlines([box([500, 700]), ...letters.map((letter) => (letter === ' ' ? new Uint8Array() : box(sizeOf(letter))))], [600, ...letters.map(advanceOf)]), ...more });

/** A list of codes with two bytes each, for the letters from number 1 on. */
function listOf(codes: number[]): Uint8Array {
  const rows = codes.map((code, index) => [code, index + 1] as const).sort(([one], [other]) => one - other);
  const ends = [...rows.map(([code]) => code), 0xffff];
  const list = words(...ends, 0, ...ends, ...rows.map(([code, id]) => id - code), 1, ...ends.map(() => 0));
  return join(words(4, list.length + 14, 0, ends.length * 2, 0, 0, 0), list);
}
/** The table that says which letter a code stands for: once for the codes as they are, once for a font that has signs of its own. */
export function lookup(codes: number[]): Uint8Array {
  const bytes = new Uint8Array(256);
  codes.forEach((code, index) => (bytes[code] = index + 1));
  return join(words(0, 2, 1, 0, 0, 20, 3, 0, 0, 282), words(0, 262, 0), bytes, listOf(codes.map((code) => 0xf000 + code)));
}
/** The same by the characters themselves. */
const characters = (letters: string[]): Uint8Array => join(words(0, 1, 3, 1, 0, 12), listOf(letters.map((letter) => letter.charCodeAt(0))));

/** The table that says what the letters are called. Those without a name have that of the sign for a missing one. */
export function called(names: (string | undefined)[]): Uint8Array {
  const known = names.filter((name) => name !== undefined);
  const numbers = names.map((name) => (name === undefined ? 0 : 258 + known.indexOf(name)));
  return join(long(0x20000), new Uint8Array(28), words(names.length + 1, 0, ...numbers), ...known.map((name) => join([name.length], latin(name))));
}

// ------------------------------------------------------------------------------- the documents

export const hex = (value: number, digits: number) => value.toString(16).padStart(digits, '0');
export const packed = (body: string | Uint8Array, says = ''): Stream => stream(deflateSync(body), `/Filter /FlateDecode ${says}`);

const inUtf16 = (text: string) => Array.from({ length: text.length }, (_, index) => hex(text.charCodeAt(index), 4)).join('');
/** Which text each code stands for, as programs write it down. */
export const toUnicode = (letters: string[], codeOf: (letter: string) => number, digits: number): Stream => packed(`/CIDInit/ProcSet findresource begin
12 dict begin begincmap /CMapType 2 def 1 begincodespacerange <${'0'.repeat(digits)}> <${'f'.repeat(digits)}> endcodespacerange
${letters.length} beginbfchar\n${letters.map((letter) => `<${hex(codeOf(letter), digits)}> <${inUtf16(letter)}>`).join('\n')}\nendbfchar
endcmap end end`);

/** The objects of a document, by their numbers, with its pages and what they say. Its fonts come after that, from number 20 on. */
export const document = (contents: string[], fonts: string, objects: Record<number, string | Stream>): Uint8Array => rawPdf('', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [${contents.map((_, index) => `${3 + index * 2} 0 R`).join(' ')}] /Count ${contents.length} /MediaBox [0 0 595 842] >>`,
  ...Object.fromEntries(contents.flatMap((content, index) => [
    [3 + index * 2, `<< /Type /Page /Parent 2 0 R /Contents ${4 + index * 2} 0 R /Resources << /Font << ${fonts} >> >> >>`],
    [4 + index * 2, packed(content)],
  ])),
  ...objects,
}).bytes;

export const descriptor = (title: string, flags: number, file: string) =>
  `<< /Type /FontDescriptor /FontName /${title} /Flags ${flags} /FontBBox [0 0 900 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 ${file} >>`;
/** The six letters that some programs make from those that are in the font. */
const tagOf = (letters: string[]) => Array.from({ length: 6 }, (_, index) => String.fromCharCode(65 + (letters.reduce((sum, letter) => sum * 31 + letter.codePointAt(0)!, index) % 26))).join('');

/** Writes a document with these texts, one for each page. */
export type Program = (texts: string[]) => Uint8Array;

/** One byte for each letter, by the order in which they come up. */
const libreOffice: Program = (texts) => {
  const letters = inOrder(texts);
  const codeOf = (letter: string) => letters.indexOf(letter) + 1;
  const title = `${tagOf(letters)}+LiberationSerif`;
  return document(texts.map((text) => `0.1 w q 0 0.028 595.275 841.861 re W* n\nBT 56.8 773.989 Td /F1 12 Tf[${Array.from(text, (letter) => `<${hex(codeOf(letter), 2)}>-2`).join('')}]TJ ET Q`), '/F1 20 0 R', {
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /${title} /FirstChar 0 /LastChar ${letters.length} /Widths [600 ${letters.map(advanceOf).join(' ')}] /FontDescriptor 21 0 R /ToUnicode 23 0 R >>`,
    21: descriptor(title, 4, '/FontFile2 22 0 R'),
    22: packed(trueType(letters, { cmap: lookup(letters.map(codeOf)) })),
    23: toUnicode(letters, codeOf, 2),
  });
};

/** Letters that an old Mac knows in one font, with the codes that they have there, and all others in another one, by their order. */
const quartz: Program = (texts) => {
  const letters = inOrder(texts);
  const [known, others] = [letters.filter((letter) => letter < '\x7f'), letters.filter((letter) => letter >= '\x7f')];
  const codeOf = (letter: string) => (letter < '\x7f' ? letter.charCodeAt(0) : 33 + others.indexOf(letter));
  const [first, last] = [Math.min(...known.map(codeOf)), Math.max(...known.map(codeOf))];
  const all = Array.from({ length: last - first + 1 }, (_, index) => String.fromCharCode(first + index));
  const write = (text: string) => text.match(/[\0-\x7e]+|[^\0-\x7e]+/g)!.map((run) => {
    const codes = Array.from(run, (letter) => String.fromCharCode(codeOf(letter)).replace(/[()\\]/, '\\$&')).join('');
    return `BT 12 0 0 12 72 ${720 - text.indexOf(run)} Tm /${run < '\x7f' ? 'TT1' : 'TT2'} 1 Tf (${codes}) Tj ET`;
  }).join('\n');
  return document(texts.map(write), '/TT1 20 0 R /TT2 23 0 R', {
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAB+Helvetica /FontDescriptor 21 0 R /Encoding /MacRomanEncoding /FirstChar ${first} /LastChar ${last} /Widths [${all.map((letter) => (known.includes(letter) ? advanceOf(letter) : 0)).join(' ')}] >>`,
    21: descriptor('AAAAAB+Helvetica', 32, '/AvgWidth 441 /MaxWidth 2000 /FontFile2 22 0 R'),
    22: packed(trueType(known, { cmap: lookup(known.map(codeOf)), post: called(known.map((letter) => nameOfLetter(letter))) })),
    23: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAC+Helvetica /FontDescriptor 24 0 R /ToUnicode 26 0 R /FirstChar 33 /LastChar ${32 + others.length} /Widths [${others.map(advanceOf).join(' ')}] >>`,
    24: descriptor('AAAAAC+Helvetica', 4, '/AvgWidth 441 /MaxWidth 2000 /FontFile2 25 0 R'),
    25: packed(trueType(others, { cmap: lookup(others.map(codeOf)), post: called(others.map((letter) => `uni0${hex(letter.charCodeAt(0), 3).toUpperCase()}`)) })),
    26: toUnicode(others, codeOf, 2),
  });
};

/** Two bytes for each letter: its number in the whole font. What is not used has its place still, without an outline. */
const word: Program = (texts) => {
  const letters = inOrder(texts);
  const whole = Array.from({ length: 0x460 - 0x20 }, (_, index) => String.fromCharCode(0x20 + index));
  const codeOf = (letter: string) => whole.indexOf(letter) + 1;
  const used = [...letters].sort();
  const glyphs = whole.map((letter) => (letters.includes(letter) && letter !== ' ' ? box(sizeOf(letter)) : new Uint8Array()));
  return document(texts.map((text) => `BT\n/F1 11.04 Tf\n1 0 0 1 72.024 760.08 Tm\n0 g\n[${Array.from(text, (letter) => `<${hex(codeOf(letter), 4)}>3`).join('')}] TJ\nET`), '/F1 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /BCDEEE+Calibri /Encoding /Identity-H /DescendantFonts 21 0 R /ToUnicode 25 0 R >>',
    21: '[22 0 R]',
    22: `<< /BaseFont /BCDEEE+Calibri /Subtype /CIDFontType2 /Type /Font /CIDToGIDMap /Identity /DW 1000 /CIDSystemInfo << /Ordering (Identity) /Registry (Adobe) /Supplement 0 >> /FontDescriptor 23 0 R /W [${used.map((letter) => `${codeOf(letter)} [${advanceOf(letter)}]`).join(' ')}] >>`,
    23: descriptor('BCDEEE+Calibri', 32, '/AvgWidth 521 /MaxWidth 1743 /FontWeight 400 /XHeight 250 /FontFile2 24 0 R'),
    24: packed(fontFile(outlines([box([500, 700]), ...glyphs], [600, ...whole.map(advanceOf)]))),
    25: toUnicode(used, codeOf, 4),
  });
};

/** Two bytes for each letter, by the order in which they come up. Qt, PDFKit and pdf-lib do it like this too. */
const cairo: Program = (texts) => {
  const letters = inOrder(texts);
  const codeOf = (letter: string) => letters.indexOf(letter) + 1;
  const title = `${tagOf(letters)}+DejaVuSans`;
  return document(texts.map((text) => `q BT\n11 0 0 11 70 758 Tm\n/f-0-0 1 Tf\n<${Array.from(text, (letter) => hex(codeOf(letter), 4)).join('')}>Tj\nET Q`), '/f-0-0 20 0 R', {
    20: `<< /Type /Font /Subtype /Type0 /BaseFont /${title} /Encoding /Identity-H /DescendantFonts [21 0 R] /ToUnicode 24 0 R >>`,
    21: `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${title} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 22 0 R /W [0 [600 ${letters.map(advanceOf).join(' ')}]] >>`,
    22: descriptor(title, 4, '/FontFile2 23 0 R'),
    23: packed(trueType(letters)),
    24: toUnicode(letters, codeOf, 4),
  });
};

/**
 * Chrome takes the font of the system like this, and any other that it may not put into a file. Every letter is a drawing with a
 * name, here by its number in that font. Some of them, as the little pictures that people write, draw something with a name too.
 *
 * Each font has room for 256 letters, by their numbers, and is called by the number of its object. Those are given out as the
 * document needs them. So are the ones of what the last page draws besides: a picture, half of it see-through, and a gradient.
 */
const chrome: Program = (texts) => {
  const idOf = (letter: string) => letter.codePointAt(0)! + 0x60;
  const codeOf = (letter: string) => idOf(letter) & 0xff;
  const partOf = (letter: string) => idOf(letter) >> 8;
  const nameOf = (letter: string) => `g${hex(idOf(letter), 3).toUpperCase()}`;
  const isPicture = (letter: string) => /\d/.test(letter);
  const parts = [...new Set(inOrder(texts).map(partOf))];
  const numberOf = (letter: string) => 20 + parts.indexOf(partOf(letter)) * 4;
  const next = 20 + parts.length * 4;
  const letters = [...inOrder(texts)].sort();
  /** The number of its drawing, and after that the one of what this draws. */
  const drawingOf = (letter: string) => 500 + letters.indexOf(letter) * 2;
  const draw = (letter: string) => `0 0 ${sizeOf(letter).join(' ')} re f`;

  const fontOf = (part: number) => {
    const own = letters.filter((letter) => partOf(letter) === part);
    const all = Array.from({ length: Math.max(...own.map(codeOf)) + 1 }, (_, code) => own.find((letter) => codeOf(letter) === code));
    const [width, height] = [0, 1].map((side) => Math.max(...own.map((letter) => sizeOf(letter)[side]!)));
    const number = numberOf(own[0]!);
    return {
      [number]: `<< /Type /Font /Subtype /Type3 /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 0 /LastChar ${all.length - 1} /FontBBox [0 0 ${width} ${height}] /CIDToGIDMap /Identity /ToUnicode ${number + 2} 0 R /FontDescriptor ${number + 1} 0 R
/Widths [${all.map((letter) => (letter === undefined ? 0 : advanceOf(letter))).join(' ')}] /Encoding << /Type /Encoding /Differences [0 ${all.map((letter) => `/${letter === undefined ? 'g0' : nameOf(letter)}`).join(' ')}] >>
/Resources << /XObject << ${own.filter(isPicture).map((letter) => `/X${nameOf(letter)} ${drawingOf(letter) + 1} 0 R`).join(' ')} >> >> /CharProcs << /g0 ${number + 3} 0 R ${own.map((letter) => `/${nameOf(letter)} ${drawingOf(letter)} 0 R`).join(' ')} >> >>`,
      [number + 1]: '<< /Type /FontDescriptor /FontName /.SFNS-Regular /Flags 4 /ItalicAngle 0 /Ascent 950 /Descent -210 /CapHeight 700 /StemV 80 >>',
      [number + 2]: toUnicode(own, codeOf, 2),
      [number + 3]: packed('600 0 0 0 500 700 d1 0 0 500 700 re f'),
    };
  };
  const pageOf = (text: string, index: number) => {
    const isLast = index === texts.length - 1;
    const runs = Array.from(text, (letter) => `/F${numberOf(letter)} 20 Tf <${hex(codeOf(letter), 2)}> Tj`).join('\n');
    const more = isLast ? `q /G${next} gs 80 0 0 -40 40 140 cm /X${next + 1} Do Q /Pattern cs /P${next + 2} scn 40 200 80 40 re f` : '';
    const fonts = [...new Set(Array.from(text, numberOf))].sort((one, other) => one - other);
    return [
      [3 + index * 2, `<< /Type /Page /Parent 2 0 R /Contents ${4 + index * 2} 0 R /Resources << ${isLast ? `/ExtGState << /G${next} ${next} 0 R >> /Pattern << /P${next + 2} ${next + 2} 0 R >> /XObject << /X${next + 1} ${next + 1} 0 R >>` : ''} /Font << ${fonts.map((number) => `/F${number} ${number} 0 R`).join(' ')} >> >> >>`],
      [4 + index * 2, packed(`1 0 0 -1 0 842 cm BT 1 0 0 -1 40 60 Tm ${runs} ET ${more}`)],
    ] as const;
  };
  return document(texts, '', {
    ...Object.fromEntries(texts.flatMap(pageOf)),
    ...Object.assign({}, ...parts.map(fontOf)) as Record<number, string | Stream>,
    [next]: '<< /Type /ExtGState /ca 0.5 >>',
    [next + 1]: packed(Uint8Array.of(255, 0, 0, 0, 160, 0, 0, 0, 255, 240, 200, 0), '/Type /XObject /Subtype /Image /Width 2 /Height 2 /BitsPerComponent 8 /ColorSpace /DeviceRGB'),
    [next + 2]: '<< /Type /Pattern /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [40 0 120 0] /Extend [true true] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0.5 0] /C1 [0 0.5 1] /N 1 >> >> >>',
    ...Object.fromEntries(letters.map((letter) => [drawingOf(letter), packed(isPicture(letter) ? `${advanceOf(letter)} 0 d0 /X${nameOf(letter)} Do` : `${advanceOf(letter)} 0 0 0 ${sizeOf(letter).join(' ')} d1 ${draw(letter)}`)])),
    ...Object.fromEntries(letters.filter(isPicture).map((letter) => [drawingOf(letter) + 1, packed(draw(letter), `/Type /XObject /Subtype /Form /BBox [0 0 ${sizeOf(letter).join(' ')}]`)])),
  });
};

/** What the letters of Bulgarian and Russian are called in fonts. `А` is the first one, and `а` comes 48 later. */
const nameOf = (letter: string): string => {
  const index = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.indexOf(letter.toUpperCase());
  return index < 0 ? nameOfLetter(letter)! : `afii${10017 + index + (letter === letter.toUpperCase() ? 0 : 48)}`;
};

/**
 * One byte for each letter, which is its code in Windows. Others, here those of Bulgarian, take the numbers that are free, in the
 * order in which they come up, and have a name. Nothing else says which letter is which. Of a letter that the document does not
 * have the width is 0. Many documents of offices are like that, and some leave out the font, because everybody has it.
 */
const distiller = (isInside: boolean): Program => (texts) => {
  const letters = inOrder(texts);
  const others = letters.filter((letter) => letter >= '\x7f');
  const codeOf = (letter: string) => (letter < '\x7f' ? letter.charCodeAt(0) : 128 + others.indexOf(letter));
  const [first, last] = [Math.min(...letters.map(codeOf)), Math.max(...letters.map(codeOf))];
  const all = Array.from({ length: last - first + 1 }, (_, index) => letters.find((letter) => codeOf(letter) === first + index));
  const title = isInside ? 'HJKLMN+TimesNewRomanPSMT' : 'TimesNewRomanPSMT';
  return document(texts.map((text) => `BT /TT0 1 Tf 12 0 0 12 72 720 Tm <${Array.from(text, (letter) => hex(codeOf(letter), 2)).join('')}> Tj ET`), '/TT0 20 0 R', {
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /${title} /FirstChar ${first} /LastChar ${last} /Widths [${all.map((letter) => (letter ? advanceOf(letter) : 0)).join(' ')}] /FontDescriptor 21 0 R
/Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 ${others.map((letter) => `/${nameOf(letter)}`).join(' ')}] >> >>`,
    21: descriptor(title, 32, isInside ? '/FontFile2 22 0 R' : ''),
    22: isInside ? packed(trueType(letters, { cmap: characters(letters) })) : 'null',
  });
};

export const PROGRAMS: Record<string, Program> = { LibreOffice: libreOffice, macOS: quartz, Word: word, cairo, Chrome: chrome, Distiller: distiller(true), 'Distiller with a font left out': distiller(false) };

/** Letters that are in a font, and nobody has typed them yet. */
export const MORE = 'ABC';
/** A page with a field that is filled in with this text, in a font called F1 that has only the letters of this file, and those. */
export function filledIn(text: string): Uint8Array {
  const letters = inOrder([text, MORE]);
  const codeOf = (letter: string) => letters.indexOf(letter) + 1;
  const says = `BT /F1 12 Tf 5 5 Td <${Array.from(text, (letter) => hex(codeOf(letter), 2)).join('')}> Tj ET`;
  return document([says], '/F1 20 0 R', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [30 0 R] /DR << /Font << /F1 20 0 R >> >> >> >>',
    3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 20 0 R >> >> /Annots [30 0 R] >>',
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Own /FirstChar 1 /LastChar ${letters.length} /Widths [${letters.map(advanceOf).join(' ')}] /FontDescriptor 21 0 R /ToUnicode 23 0 R >>`,
    21: descriptor('AAAAAA+Own', 4, '/FontFile2 22 0 R'),
    22: packed(trueType(letters, { cmap: lookup(letters.map(codeOf)) })),
    23: toUnicode(letters, codeOf, 2),
    30: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (x) /Rect [50 600 300 640] /F 4 /DA (/F1 12 Tf 0 g) /AP << /N 31 0 R >> >>',
    31: stream(says, '/Type /XObject /Subtype /Form /BBox [0 0 250 40] /Resources << /Font << /F1 20 0 R >> >>'),
  });
}

/** The letters that the fonts of a file say they have, in the order in which they say it. */
export async function spelled(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file);
  const streams = context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream && !object.dict.has(PDFName.of('Subtype')) ? [object] : []));
  return streams.map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')).flatMap((text) => text.split(/beginbfchar|endbfchar/).filter((_, index) => index % 2 === 1))
    .flatMap((list) => [...list.matchAll(/<[\da-f]+> <([\da-f]+)>/gi)].map(([, code]) => Buffer.from(code!, 'hex').swap16().toString('utf16le'))).join('');
}
