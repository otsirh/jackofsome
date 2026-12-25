import { deflateSync } from 'node:zlib';
import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** As high as three pages, and a little darker with every row. The name is among its pixels, which are as gray as the numbers of its letters. */
const [WIDTH, HEIGHT] = [120, 510];
const pixels = Buffer.from(Array.from({ length: WIDTH * HEIGHT }, (_, index) => 250 - Math.floor(index / WIDTH / 3)));
pixels.write(NAME, 250 * WIDTH + 40, 'latin1');

/** Many websites save a page like this: as one tall picture, moved up on every page of the PDF. */
const receipt = rawPdf('receipt.pdf', {
  ...rawPages(['', '', '', 'Terms']),
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Whole 12 0 R >> >>',
  ...Object.fromEntries([0, 1, 2].map((index) => [5 + 2 * index, stream(`q 595 0 0 ${3 * 842} 0 ${842 * (index - 2)} cm /Whole Do Q`)])),
  12: stream(deflateSync(pixels), `/Type /XObject /Subtype /Image /Width ${WIDTH} /Height ${HEIGHT} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`),
});

test('pages with other parts of a picture that was covered become pictures too', async ({ page, site, looks }) => {
  expect(receipt).toHold(NAME);
  await site.open('/pdf-redact');
  await site.drop(receipt);
  await site.drag(page.getByRole('region', { name: 'Page 2', exact: true }), [180, 380], [280, 415], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(saved).not.toHold(NAME);
  await expect(page.getByRole('status')).toContainText('2 more pages are now pictures');
  // They look the same, and a page that has nothing to do with the picture is what it was.
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', '', 'Terms']);
  for (const number of [1, 3]) expect(await looks.pdf(saved, { page: number })).toLookLike(await looks.pdf(receipt, { page: number }));
});
