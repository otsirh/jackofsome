import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { insideFont } from '../../e2e/src/samples/insideFont.ts';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { OPS } from '../src/pdfjs.ts';
import './ownWorker.ts';

const ONE = 'Ivan';
const OTHER = 'Lzbu';
/** Both fonts have only their own four letters, with the numbers from 33 on. So "!" is an I in one of them and an L in the other. */
const counted = (letters: string) => Object.fromEntries(Array.from(letters, (letter, index) => [33 + index, letter]));
const CODES = '<21222324> Tj';
const table = (letters: string) => stream(`1 begincodespacerange <00> <ff> endcodespacerange ${letters.length} beginbfchar ${Array.from(letters, (letter, index) => `<${(33 + index).toString(16)}> <${letter.charCodeAt(0).toString(16).padStart(4, '0')}>`).join(' ')} endbfchar`);
const fonts = {
  ...(await insideFont(20, counted(ONE), { says: '/ToUnicode 23 0 R', name: 'AAAAAA+One' })), 23: table(ONE),
  ...(await insideFont(30, counted(OTHER), { says: '/ToUnicode 33 0 R', name: 'BBBBBB+Other' })), 33: table(OTHER),
};
const drawing = (content: string, resources = '') => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 300 300] ${resources && `/Resources << ${resources} >>`}`);

/** What is read on a page that draws this, and what it draws. */
async function read(content: string, objects: Record<number, ReturnType<typeof stream>>): Promise<[read: string[], drawn: string[]]> {
  const { bytes } = rawPdf('fonts.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 4: stream(content),
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 20 0 R /F2 30 0 R >> /XObject << /X1 10 0 R /X2 11 0 R >> >> >>',
    ...fonts, ...objects,
  });
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const { items } = await page.getTextContent();
  const { fnArray, argsArray } = await page.getOperatorList();
  await doc.loadingTask.destroy();
  const drawn = [...fnArray.entries()].filter(([, command]) => command === OPS.showText).map(([at]) => (argsArray[at] as [{ unicode?: string }[]])[0].map(({ unicode = '' }) => unicode).join(''));
  return [items.flatMap((item) => ('str' in item && item.str.trim() ? [item.str] : [])), drawn];
}
const line = (y: number, font = '', codes = CODES) => `BT ${font} 1 0 0 1 20 ${y} Tm ${codes} ET`;

test.each<[string, string, Record<number, ReturnType<typeof stream>>, string[]]>([
  ['another font is called the same and is as large', `${line(200, '/F1 12 Tf')} /X1 Do`, { 10: drawing(line(100, '/F1 12 Tf'), '/Font << /F1 30 0 R >>') }, [ONE, OTHER]],
  ['the page writes on after it', `${line(200, '/F1 12 Tf')} /X1 Do ${line(50, '/F1 12 Tf')} /X1 Do ${line(20)}`, { 10: drawing(line(100, '/F1 12 Tf'), '/Font << /F1 30 0 R >>') }, [ONE, OTHER, ONE, OTHER, ONE]],
  ['it asks for no font', `/F2 12 Tf /X1 Do ${line(50, '/F1 12 Tf')}`, { 10: drawing(line(100), '/Font << /F2 20 0 R >>') }, [OTHER, ONE]],
  ['it has no fonts itself', `${line(200, '/F1 12 Tf')} /X1 Do`, { 10: drawing(line(100, '/F1 12 Tf')) }, [ONE, ONE]],
  ['one is in the other', `/F1 12 Tf /X1 Do ${line(50)}`, {
    10: drawing(`${line(200, '/F1 12 Tf')} /X3 Do ${line(150, '/F1 12 Tf')}`, '/Font << /F1 30 0 R >> /XObject << /X3 11 0 R >>'),
    11: drawing(`${line(100, '/F1 12 Tf')} ${line(80, '/F1 12 Tf')}`, '/Font << /F1 20 0 R >>'),
  }, [OTHER, ONE, ONE, OTHER, ONE]],
  ['its letters are as large only once it is there', `${line(200, '/F1 12 Tf')} q 2 0 0 2 0 0 cm /X1 Do Q`, { 10: drawing(line(100, '/F1 12 Tf'), '/Font << /F1 30 0 R >>') }, [ONE, OTHER]],
])('the letters in a drawing are read by its own fonts: %s', async (_, content, objects, expected) => {
  expect(await read(content, objects)).toEqual([expected, expected]);
});
