import { deflateSync } from 'node:zlib';
import { stream } from '../../e2e/src/samples/rawPdf.ts';
import { advanceOf, document, hex, inOrder, join, latin, sizeOf, type Program } from './fonts.ts';

/** How the second part of such a font is hidden, and every letter in it once more. */
function hide(bytes: Uint8Array, key: number): Uint8Array {
  return Uint8Array.from([0, 0, 0, 0, ...bytes], (byte) => {
    const hidden = byte ^ (key >> 8);
    key = ((hidden + key) * 52845 + 22719) & 0xffff;
    return hidden;
  });
}
const [OF_FILE, OF_LETTER] = [55665, 4330];

export const numbers = (...values: number[]) => values.flatMap((value) => [255, value >> 24, value >> 16, value >> 8, value].map((byte) => byte & 0xff));
const [HSBW, HLINETO, VLINETO, CLOSE, CALL, RETURN, END] = [13, 6, 7, 9, 10, 11, 14];

/** A font file with these shared pieces, and these letters with their commands. */
export function type1(shapes: Record<string, number[]>, { title = 'Own', codes = {}, pieces = [] }: { title?: string; codes?: Record<string, number>; pieces?: number[][] } = {}): { bytes: Uint8Array; lengths: string } {
  const entry = (ahead: string, code: number[], behind: string) => {
    const hidden = hide(Uint8Array.from(code), OF_LETTER);
    return join(latin(`${ahead} ${hidden.length} RD `), hidden, latin(` ${behind}\n`));
  };
  const clear = latin(`%!PS-AdobeFont-1.0: SFRM1000 0.2.2
%%CreationDate: 1st April 2001
11 dict begin
/FontInfo 6 dict dup begin /Notice (Copyright (c) 2001) readonly def end readonly def
/FontName /${title} def
/Encoding 256 array
0 1 255 {1 index exch /.notdef put} for
${Object.entries(codes).map(([name, code]) => `dup ${code} /${name} put`).join('\n')}
readonly def
/PaintType 0 def /FontType 1 def /FontMatrix[0.001 0 0 0.001 0 0]readonly def
/FontBBox{-189 -321 1456 937}readonly def
currentdict end
currentfile eexec
`);
  const hidden = hide(join(
    latin('dup/Private 13 dict dup begin/RD{string currentfile exch readstring pop}executeonly def/ND{noaccess def}executeonly def/NP{noaccess put}executeonly def\n/BlueValues[-15 0 700 715]def/MinFeature{16 16}def/password 5839 def\n'),
    latin(`/Subrs ${pieces.length} array\n`), ...pieces.map((piece, index) => entry(`dup ${index}`, piece, 'NP')), latin('ND\n'),
    latin(`2 index/CharStrings ${Object.keys(shapes).length + 1} dict dup begin\n`),
    ...Object.entries(shapes).map(([name, code]) => entry(`/${name}`, code, 'ND')),
    entry('/.notdef', [...numbers(0, 500), HSBW, END], 'ND'),
    latin('end\nend\nreadonly put\nnoaccess put\ndup/FontName get exch definefont pop\nmark currentfile closefile\n'),
  ), OF_FILE);
  const last = latin(`${`${'0'.repeat(64)}\n`.repeat(8)}cleartomark\n`);
  return { bytes: join(clear, hidden, last), lengths: `/Length1 ${clear.length} /Length2 ${hidden.length} /Length3 ${last.length}` };
}

/** All the letters that the font has in any document. */
const ALL = Array.from({ length: 0x460 - 0x20 }, (_, index) => String.fromCharCode(0x20 + index)).filter((letter) => letter < '\x7f' || (letter >= 'А' && letter <= 'я'));
/** Each letter has its code and its name in the font, in any document. */
const nameOf = (letter: string) => {
  const place = letter.charCodeAt(0) - 0x410;
  // Between the sixth and the seventh letter there is one that has its place elsewhere in Unicode.
  if (place >= 0) return `afii${10017 + place + (place >= 32 ? 16 : 0) + (place % 32 >= 6 ? 1 : 0)}`;
  return /[A-Za-z]/.test(letter) ? letter : ({ ' ': 'space', '-': 'hyphen' }[letter] ?? 'zero one two three four five six seven eight nine'.split(' ')[Number(letter)]!);
};
const codeOf = (letter: string) => (letter < '\x7f' ? letter.charCodeAt(0) : letter.charCodeAt(0) - 0x410 + 0xc0);

const pdfTex: Program = (texts) => {
  const letters = inOrder(texts).sort();
  const [names, codes] = [letters.map(nameOf), letters.map(codeOf)];
  const title = 'ABCDEF+SFRM1000';
  // What a letter looks like is in a piece of its own, as if others shared it. Where a document does not need one, it is empty.
  const shapeOf = (letter: string) => {
    const [width, height] = sizeOf(letter);
    return letter === ' ' ? [] : [...numbers(width), HLINETO, ...numbers(height), VLINETO, ...numbers(-width), HLINETO, CLOSE];
  };
  const pieces = [[], [], [], [], ...ALL.map((letter) => (letters.includes(letter) ? shapeOf(letter) : []))].map((code) => [...code, RETURN]);
  const shapes = letters.map((letter) => [...numbers(50, advanceOf(letter)), HSBW, ...numbers(4 + ALL.indexOf(letter)), CALL, END]);
  const { bytes, lengths } = type1(Object.fromEntries(shapes.map((shape, index) => [names[index]!, shape])), {
    title, pieces, codes: Object.fromEntries(codes.map((code, index) => [names[index]!, code])),
  });
  const widths = Array.from({ length: Math.max(...codes) - Math.min(...codes) + 1 }, (_, index) => letters[codes.indexOf(Math.min(...codes) + index)]);
  return document(texts.map((text) => `BT\n/F8 9.9626 Tf 148.712 707.125 Td [${text.split(/(?<= )/).map((word) => `<${Array.from(word, (letter) => hex(codeOf(letter), 2)).join('')}>`).join('-28')}]TJ\nET`), '/F8 20 0 R', {
    20: `<< /Type /Font /Subtype /Type1 /BaseFont /${title} /FontDescriptor 21 0 R /FirstChar ${Math.min(...codes)} /LastChar ${Math.max(...codes)} /Widths [${widths.map((letter) => (letter ? advanceOf(letter) : 500)).join(' ')}]
/Encoding << /Type /Encoding /Differences [${letters.map((_, index) => `${codes[index]}/${names[index]}`).join(' ')}] >> >>`,
    21: `<< /Type /FontDescriptor /FontName /${title} /Flags 4 /FontBBox [-189 -321 1456 937] /Ascent 689 /CapHeight 689 /Descent -194 /ItalicAngle 0 /StemV 50 /XHeight 430 /CharSet (${names.map((name) => `/${name}`).join('')}) /FontFile 22 0 R >>`,
    22: stream(deflateSync(bytes), `/Filter /FlateDecode ${lengths}`),
  });
};

export const TYPE1_PROGRAMS: Record<string, Program> = { pdfTeX: pdfTex };
