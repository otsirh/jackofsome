import { expect, test } from 'vitest';
import { insideFont } from '../../../packages/e2e/src/samples/insideFont.ts';
import { rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { download } from './download.ts';

const NAME = 'Ivan Petrov';
const LETTERS = [...new Set(NAME)];
const SPACE = 2;
/** The same letter has the same code in any document, but for the space. */
const asEver = (letter: string) => (letter === ' ' ? SPACE : letter.charCodeAt(0));
/** Or the letters are counted as they come up. */
const counted = (letter: string) => 33 + LETTERS.indexOf(letter);

interface Kind {
  codeOf: (letter: string) => number;
  isWide?: boolean;
  /** What the table has for the space. */
  says?: string;
}
/** The name in such a font. Its table has all of the letters but the space. */
async function inFont({ codeOf, isWide, says }: Kind): Promise<{ codes: string; objects: Record<number, string | Stream> }> {
  const hex = (code: number, digits = isWide ? 4 : 2) => code.toString(16).padStart(digits, '0');
  const codes = LETTERS.map((letter) => [codeOf(letter), letter] as const).sort(([one], [other]) => one - other);
  const lines = codes.flatMap(([code, letter]) => (letter !== ' ' ? `<${hex(code)}> <${hex(letter.charCodeAt(0), 4)}>` : says ? `<${hex(code)}> <${says}>` : []));
  const own = await insideFont(20, Object.fromEntries(codes), { says: '/ToUnicode 23 0 R' });
  const shapes = Buffer.alloc(512);
  // The file of the font has them in this order.
  for (const [index, [code]] of codes.entries()) shapes.writeUInt16BE(index + 1, code * 2);
  const two: Record<number, string | Stream> = {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Own /Encoding /Identity-H /DescendantFonts [24 0 R] /ToUnicode 23 0 R >>',
    24: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEF+Own /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /FontDescriptor 21 0 R /CIDToGIDMap 25 0 R >>',
    25: stream(shapes),
  };
  return {
    codes: `<${Array.from(NAME, (letter) => hex(codeOf(letter))).join('')}>`,
    objects: {
      ...own, ...(isWide && two),
      23: stream(`1 begincodespacerange <${hex(0)}> <${isWide ? 'ffff' : 'ff'}> endcodespacerange ${lines.length} beginbfchar ${lines.join(' ')} endbfchar`),
    },
  };
}

// The name is on two pages in this font, and on a third one as everywhere.
test.each<[string, Kind]>([
  ['codes as ever', { codeOf: asEver }],
  ['letters that are counted', { codeOf: counted }],
  ['two bytes', { codeOf: asEver, isWide: true }],
  ['its number for it', { codeOf: asEver, isWide: true, says: '0002' }],
  ['a sign of its own for it', { codeOf: asEver, says: 'f020' }],
])('a name is found on every page where a font does not say which of its letters is the space: %s', async (_, kind) => {
  const { codes, objects } = await inFont(kind);
  const page = (contents: number) => `<< /Type /Page /Parent 2 0 R /Contents ${contents} 0 R /Resources << /Font << /F1 20 0 R /F2 9 0 R >> >> >>`;
  const { bytes } = rawPdf('contract.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 300 100] >>',
    3: page(6), 4: page(6), 5: page(7), 6: stream(`BT /F1 12 Tf 40 40 Td ${codes} Tj ET`), 7: stream(`BT /F2 12 Tf 40 40 Td (${NAME}) Tj ET`),
    9: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', ...objects,
  });
  for (const [covered, others] of [[0, [1, 2]], [2, [0, 1]]] as const) {
    const { saved } = await download(bytes, [{ x: 35, y: 45, width: 100, height: 22, page: covered }]);
    expect({ searched: saved.searched, leftovers: saved.leftovers, unread: saved.unread, unreadOn: saved.unreadOn }, `a box on page ${covered + 1}`)
      .toEqual({ searched: [NAME], leftovers: [{ text: NAME, pages: others }], unread: [], unreadOn: [] });
  }
});
