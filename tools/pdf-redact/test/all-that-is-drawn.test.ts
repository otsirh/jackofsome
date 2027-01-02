import { describe, expect, test } from 'vitest';
import { drawnFont } from '../../../packages/e2e/src/samples/drawnFont.ts';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { download, redOn } from './download.ts';

type Objects = Parameters<typeof rawPdf>[1];

/** What draws some words, in red. */
const text = (words: string, x: number, y: number, size = 12, colour = '1 0 0') => `${colour} rg BT /F1 ${size} Tf ${x} ${y} Td (${words}) Tj ET `;
const FONTS = '/Font << /F1 5 0 R /F2 30 0 R >>';
const drawing = (content: string, more = '') => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 420 300] /Resources << ${FONTS} >> ${more}`);
/** Two pages. The second one says the name and the number in an ordinary way. */
const contract = (content: string, { page = '', resources = '', more = {} }: { page?: string; resources?: string; more?: Objects } = {}): Objects => ({
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 300] /Contents 4 0 R /Resources << ${FONTS} ${resources} >> ${page} >>`,
  4: stream(`BT /F1 12 Tf 40 250 Td (The parties agree.) Tj ET ${content}`),
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  6: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 300] /Contents 7 0 R /Resources << ${FONTS} >> >>`,
  7: stream('BT /F1 12 Tf 40 200 Td (Heirs of Maria Petrova, Plovdiv) Tj 0 -60 Td (No. 8001014509) Tj ET'),
  ...more,
});
const [NAME, NUMBER] = ['Maria Petrova', '8001014509'];
/** Over the name and over the number on the second page, and over what the first one shows, which is between 90 and 130 from the foot of it. */
const [OVER_NAME, OVER_NUMBER, OVER_ALL] = [{ page: 1, x: 82, y: 87, width: 88, height: 18 }, { page: 1, x: 55, y: 147, width: 90, height: 18 }, { x: 20, y: 165, width: 260, height: 50 }];

/** Something that lies on the first page, and is drawn like this. */
const note = (kind: string, content: string) => ({ page: '/Annots [21 0 R]', more: {
  21: `<< /Type /Annot ${kind} /F 4 /Rect [30 90 230 130] /AP << /N 22 0 R >> >>`, 22: stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 200 40] /Resources << ${FONTS} >>`),
} });
const OLD_FIGURES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const figures = (toUnicode: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode ${toUnicode} >>`;

/** The ways in which a page can show a name or a number that pdf.js does not read from it, or not as what it is. */
const WAYS: Record<string, [Objects, says?: string]> = {
  'in the look of a signature': [contract('', note('/Subtype /Widget /FT /Sig /T (Signature1)', text('Digitally signed by', 5, 24, 12, '0 0 0') + text(NAME, 5, 8)))],
  'on a stamp, beside what is noted in it': [contract('', note('/Subtype /Stamp /Contents (Approved)', text('Approved by', 5, 24, 12, '0 0 0') + text(NAME, 5, 8)))],
  'in a line that the edge of the page goes through': [contract(text(NAME, 40, 99, 20), { page: '/CropBox [0 102 420 300]' })],
  'in a drawing that the page has twice, first outside of itself': [contract('q 1 0 0 1 0 -400 cm /X Do Q /X Do', { resources: '/XObject << /X 21 0 R >>', more: { 21: drawing(text(NAME, 40, 100)) } })],
  'in a pattern': [contract('/Pattern cs /P scn 30 90 200 40 re f', { resources: '/Pattern << /P 21 0 R >>', more: {
    21: stream(text(NAME, 10, 12), `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 200 40] /XStep 200 /YStep 40 /Matrix [1 0 0 1 30 90] /Resources << ${FONTS} >>`),
  } })],
  'in a mask that something red shines through': [contract('/G gs 1 0 0 rg 30 90 200 40 re f', { resources: '/ExtGState << /G << /SMask << /Type /Mask /S /Luminosity /G 21 0 R >> >> >>', more: {
    21: drawing(text(NAME, 40, 100).replace('1 0 0 rg', '1 g'), '/Group << /S /Transparency /CS /DeviceGray >>'),
  } })],
  'in a letter that is a drawing itself': [contract('BT /F2 1 Tf 40 100 Td (a) Tj ET', { more: {
    30: '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 100 20] /FontMatrix [1 0 0 1 0 0] /FirstChar 97 /LastChar 97 /Widths [100] /Encoding << /Differences [97 /a] >> /CharProcs << /a 31 0 R >> /Resources << /Font << /F1 5 0 R >> >> >>',
    31: stream(`100 0 d0 ${text(NAME, 0, 0)}`),
  } })],
  'in a pattern that letters are filled with': [contract('/Pattern cs /P scn BT /F1 60 Tf 30 90 Td (MMM) Tj ET', { resources: '/Pattern << /P 21 0 R >>', more: {
    21: stream(text(NAME, 10, 12), `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 200 90] /XStep 200 /YStep 90 /Matrix [1 0 0 1 30 90] /Resources << ${FONTS} >>`),
  } })],
  'in letters that are little pictures': [contract('1 0 0 rg BT /F2 .12 Tf 1 0 0 1 40 100 Tm (Maria) Tj 1 0 0 1 80 100 Tm (Petrova) Tj ET', { more: drawnFont('MariaPetrov', 30) })],
  'in small capitals, by the names of these letters': [contract('1 0 0 rg BT /F2 12 Tf 40 100 Td (MARIA) Tj 50 0 Td (PETROVA) Tj ET', { more: drawnFont('MARIPETOV', 30, { matrix: '.01 0 0 .01 0 0', nameOf: (letter) => `${letter}small` }) })],
  'in figures that go below the line, by their names': [contract(`1 0 0 rg BT /F2 12 Tf 40 100 Td (${NUMBER}) Tj ET`, { more: drawnFont('0123456789', 30, { matrix: '.01 0 0 .01 0 0', nameOf: (figure) => `${OLD_FIGURES[Number(figure)]}oldstyle` }) }), NUMBER],
  'in such figures, by the table of the font': [contract(text(NUMBER, 40, 100).replace('F1', 'F2'), { more: {
    30: figures('31 0 R'), 31: stream('1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfrange <30> <39> <f730> endbfrange'),
  } }), NUMBER],
  'in letters that are not to be seen at all': [contract(text(NAME, 40, 100).replace('BT', 'BT 3 Tr'))],
};

describe('a name or a number is known, and found wherever else it is', () => {
  test.each(Object.entries(WAYS))('%s', async (_, [objects, says = NAME]) => {
    const own = (texts: string[]) => texts.filter((text) => text.toLowerCase().includes(says.toLowerCase())).length;
    const { saved } = await download(rawPdf('contract.pdf', objects).bytes, [OVER_ALL]);
    expect(own([...saved.searched])).toBe(1);
    expect(saved.leftovers.filter(({ text }) => own([text]))).toMatchObject([{ pages: [1] }]);
    expect([saved.unread, saved.unreadOn]).toEqual([[], []]);
  });
});

describe('the other way round it is found there as well, and the button covers it so that nothing of it can be seen', () => {
  test.each(Object.entries(WAYS))('%s', async (_, [objects, says = NAME]) => {
    const { saved, again } = await download(rawPdf('contract.pdf', objects).bytes, [says === NAME ? OVER_NAME : OVER_NUMBER]);
    expect(saved.leftovers).toEqual([{ text: says, pages: [0] }]);
    const covered = await again();
    expect(covered).toMatchObject({ leftovers: [], exposed: [], unreadOn: [], unseenOn: [] });
    expect(await redOn(covered.bytes, 0)).toBeUndefined();
  });
});

test('a box that leaves the feet of such little pictures in sight is said to, and the button covers these too', async () => {
  const [objects] = WAYS['in letters that are little pictures']!;
  // They stand 200 under the top of the page, and the box ends just above that.
  const { saved, again } = await download(rawPdf('contract.pdf', objects).bytes, [{ x: 30, y: 180, width: 200, height: 19 }]);
  expect(saved.exposed).toMatchObject([{ text: NAME, pages: [0] }]);
  expect(await redOn(saved.bytes, 0)).toBeDefined();
  expect(await redOn((await again()).bytes, 0)).toBeUndefined();
});

test('little pictures that the file calls spaces are not passed over in silence', async () => {
  const line = '1 0 0 rg BT /F2 .12 Tf 1 0 0 1 40 100 Tm (Maria) Tj 1 0 0 1 80 100 Tm (Petrova) Tj ET';
  // Each by the name of a space of another width.
  const { bytes } = rawPdf('contract.pdf', contract(line, { more: drawnFont('MariaPetrov', 30, { nameOf: (letter) => `uni200${'MariPetov'.indexOf(letter)}` }) }));
  const { saved: under } = await download(bytes, [OVER_ALL]);
  expect([under.unread.length, [...under.searched]]).toEqual([1, []]);
  const { saved: elsewhere } = await download(bytes, [OVER_NAME]);
  expect(elsewhere).toMatchObject({ leftovers: [], unreadOn: [0] });
});
