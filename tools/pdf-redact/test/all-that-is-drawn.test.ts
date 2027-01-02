import { describe, expect, test } from 'vitest';
import { drawnFont } from '../../../packages/e2e/src/samples/drawnFont.ts';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { download, redOn } from './download.ts';

type Objects = Parameters<typeof rawPdf>[1];

const FONTS = '/Font << /F1 5 0 R /F2 30 0 R >>';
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
const NAME = 'Maria Petrova';
/** Over the name and over the number on the second page, and over what the first one shows, which is between 90 and 130 from the foot of it. */
const [OVER_NAME, OVER_NUMBER, OVER_ALL] = [{ page: 1, x: 82, y: 87, width: 88, height: 18 }, { page: 1, x: 55, y: 147, width: 90, height: 18 }, { x: 20, y: 165, width: 260, height: 50 }];

/** The ways in which a page can show a name or a number that pdf.js does not read from it, or not as what it is. */
const WAYS: Record<string, [Objects, says?: string]> = {
  'in letters that are little pictures': [contract('1 0 0 rg BT /F2 .12 Tf 1 0 0 1 40 100 Tm (Maria) Tj 1 0 0 1 80 100 Tm (Petrova) Tj ET', { more: drawnFont('MariaPetrov', 30) })],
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
