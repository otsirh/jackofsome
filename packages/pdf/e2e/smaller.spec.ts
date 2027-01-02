import { deflateSync } from 'node:zlib';
import { expect, rawPdf, stream, test, type Look } from '@jackofsome/e2e';

interface Scan {
  name: string;
  width: number;
  height: number;
  says: string;
  /** What is at the beginning and at the end of a row, above and below. */
  rows: [above: [number[], number[]], below: [number[], number[]]];
  shown: string[];
}

const COLOURS = [[220, 40, 30], [30, 160, 60], [30, 60, 200], [240, 200, 40]] as const;
const inColour: Pick<Scan, 'says' | 'rows' | 'shown'> = {
  says: '/ColorSpace /DeviceRGB /BitsPerComponent 8',
  rows: [[[...COLOURS[0]], [...COLOURS[1]]], [[...COLOURS[2]], [...COLOURS[3]]]],
  shown: ['#dc281e', '#1ea03c', '#1e3cc8', '#f0c828'],
};
/** Eight dots of it are a byte, and half a row has to be whole ones. A zero is ink, unless it is reversed. */
const inBits = (says: string, ink: string): Pick<Scan, 'says' | 'rows' | 'shown'> => {
  const [zero, one] = says.includes('/Decode [1 0]') ? ['#ffffff', ink] : [ink, '#ffffff'];
  return { says: `${says} /BitsPerComponent 1`, rows: [[[0], [255]], [[255], [0]]], shown: [zero, one, one, zero] };
};

/** None of them fits into a canvas. The last two are sheets of A1 and of A0 in which every inch has 600 dots. */
const SCANS: Scan[] = [
  { name: 'a long chat', width: 60, height: 40_000, ...inColour },
  { name: 'wider than any browser reads', width: 66_000, height: 60, ...inColour },
  { name: 'a roll of paper', width: 64, height: 200_000, ...inBits('/ColorSpace /DeviceGray', '#000000') },
  { name: 'one with a print on all of it', width: 200_000, height: 64, ...inBits('/ColorSpace /DeviceGray /Decode [1 0]', '#000000') },
  { name: 'a plan', width: 14_032, height: 19_860, ...inBits('/ImageMask true', '#dc281e') },
  { name: 'a plan that says nothing of what its bits mean', width: 14_032, height: 19_860, ...inBits('/ImageMask true /Decode null', '#dc281e') },
  { name: 'a large plan', width: 19_856, height: 28_080, ...inBits('/ImageMask true /Decode [1 0]', '#dc281e') },
];

function pictureOf({ width, height, says, rows }: Scan) {
  const dots = /Component 1$/.test(says) ? 8 : 1;
  const [above, below] = rows.map((row) => Buffer.concat(row.map((sample) => Buffer.alloc((width / dots / 2) * sample.length, Uint8Array.from(sample)))));
  const samples = Buffer.concat(Array.from({ length: height }, (_, y) => (y < height / 2 ? above! : below!)));
  return stream(new Uint8Array(deflateSync(samples, { level: 1 })), `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${says} /Filter /FlateDecode`);
}

/** A page for each. */
const scans = () => rawPdf('scans.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [${SCANS.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${SCANS.length} /MediaBox [0 0 200 200] >>`,
  3: stream('0.8627 0.1569 0.1176 rg 200 0 0 200 0 0 cm /Scan Do'),
  ...Object.fromEntries(SCANS.flatMap((scan, index) => [
    [4 + index * 2, `<< /Type /Page /Parent 2 0 R /Contents 3 0 R /Resources << /XObject << /Scan ${5 + index * 2} 0 R >> >> >>`],
    [5 + index * 2, pictureOf(scan)],
  ])),
});

const quartersOf = (look: Look) => [[1, 1], [3, 1], [1, 3], [3, 3]].map(([x, y]) => look.at((look.width * x!) / 4, (look.height * y!) / 4));

test('a picture that is too large for a canvas is seen, and has its own colours, on the screen and in the new file', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(scans());
  const paperOf = (number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
  for (const [index, { name, shown }] of SCANS.entries()) {
    await paperOf(index + 1).scrollIntoViewIfNeeded();
    await expect.poll(async () => quartersOf(await looks.screen(paperOf(index + 1))), { message: name, timeout: 30_000 }).toEqual(shown);
  }
  // A page with a box is saved as a picture of what was seen.
  await paperOf(1).scrollIntoViewIfNeeded();
  await site.drag(paperOf(1), [5, 5], [25, 25], 200);
  const saved = quartersOf(await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })), { page: 1 }));
  for (const [index, colour] of SCANS[0]!.shown.entries()) expect(saved[index]!).toBeColor(colour, 4);
});
