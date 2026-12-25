import { deflateSync } from 'node:zlib';
import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

/** What Illustrator hangs on the first page that it saves: its whole document, with all of the pages, packed once more by itself. */
const PRIVATE = '/PieceInfo << /Illustrator << /Private << /AIPrivateData1 8 0 R >> >> >>';
/** A drawing on the page has the same, and so has a file that is attached to the page without a mark. */
const offer = rawPdf('offer.pdf', {
  ...rawPages(['Cover', 'Price: 48200'], `${PRIVATE} /AF [<< /Type /Filespec /UF (source.xlsx) /EF << /F 8 0 R >> >>]`),
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Logo 9 0 R >> >>',
  5: stream('/Logo Do BT /F1 20 Tf 60 742 Td (Cover) Tj ET'),
  8: stream(deflateSync(Buffer.concat([Buffer.from('%AI12_CompressedData'), deflateSync('All pages: Cover, Price: 48200')])), '/Filter /FlateDecode'),
  9: stream('0 0.5 0 rg 60 600 100 50 re f', `/Type /XObject /Subtype /Form /BBox [0 0 595 842] ${PRIVATE}`),
});

test('a deleted page does not stay in what a program keeps for itself on another', async ({ page, site, looks }) => {
  expect(offer).toHold('All pages: Cover, Price: 48200');
  await site.open('/pdf-pages');
  await site.drop(offer);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(saved).not.toHold('Price');
  expect(saved).not.toHold('source.xlsx');
  // The other page is what it was.
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Cover']);
  expect(await looks.pdf(saved)).toLookLike(await looks.pdf(offer), { within: 0 });
});
