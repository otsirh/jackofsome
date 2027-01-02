import { expect, test } from 'vitest';
import { insideFont } from '../../../packages/e2e/src/samples/insideFont.ts';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { download } from './download.ts';

const NAME = 'Ivan Petrov';
/** A text whose letters have numbers as they come up, from 33 on, and what the font for it says of them. */
function counted(text: string) {
  const letters = [...new Set(text)];
  const numbers = new Map(letters.map((letter, index) => [letter, (33 + index).toString(16)]));
  const lines = letters.map((letter) => `<${numbers.get(letter)}> <${letter.charCodeAt(0).toString(16).padStart(4, '0')}>`);
  return {
    codes: `<${Array.from(text, (letter) => numbers.get(letter)).join('')}>`,
    letters: Object.fromEntries(letters.map((letter, index) => [33 + index, letter])),
    table: stream(`1 begincodespacerange <00> <ff> endcodespacerange ${lines.length} beginbfchar ${lines.join(' ')} endbfchar`),
  };
}
const [heading, name] = [counted('Contract of sale'), counted(NAME)];

/** On the first page the name is in a drawing, which has a font of its own. On the second one it is there as everywhere. */
const contract = async (own: string, size: number) => rawPdf('contract.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 100] >>',
  3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 20 0 R >> /XObject << /X1 7 0 R >> >> >>', 5: stream(`BT /F1 12 Tf 40 70 Td ${heading.codes} Tj ET /X1 Do`),
  4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Resources << /Font << /F1 8 0 R >> >> >>', 6: stream(`BT /F1 12 Tf 40 40 Td (${NAME}) Tj ET`),
  7: stream(`BT /${own} ${size} Tf 40 40 Td ${name.codes} Tj ET`, `/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Resources << /Font << /${own} 30 0 R >> >>`),
  8: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ...(await insideFont(20, heading.letters, { says: '/ToUnicode 23 0 R', name: 'AAAAAA+One' })), 23: heading.table,
  ...(await insideFont(30, name.letters, { says: '/ToUnicode 33 0 R', name: 'BBBBBB+Other' })), 33: name.table,
}).bytes;

// The second one has other names. But in the file that is made, both fonts would be the first ones of their lists.
test.each([['called the same and as large', 'F1', 12], ['called otherwise', 'F2', 12], ['larger', 'F1', 12.5]])('a name is found in a drawing with a font of its own, and from there on another page: %s', async (_, own, size) => {
  for (const [page, other] of [[0, 1], [1, 0]] as const) {
    const { saved } = await download(await contract(own, size), [{ x: 35, y: 45, width: 100, height: 22, page }]);
    expect({ covered: saved.searched, leftovers: saved.leftovers, unread: saved.unread }, `a box on page ${page + 1}`).toEqual({ covered: [NAME], leftovers: [{ text: NAME, pages: [other] }], unread: [] });
  }
});
