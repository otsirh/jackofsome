import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

test('a picture that a reader would never get to the end of is left out, and all pages are shown', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(rawPdf('scans.pdf', {
    ...rawPages(['First', '', 'Third']),
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Scan 30 0 R >> >>',
    7: stream('BT /F1 20 Tf 60 742 Td (Second) Tj ET q 200 0 0 100 60 542 cm /Scan Do Q'),
    30: stream(new Uint8Array(100), '/Type /XObject /Subtype /Image /Width 10 /Height 10 /ColorSpace /DeviceGray /BitsPerComponent 2147483647'),
  }));
  const tiles = page.getByRole('listitem');
  for (const index of [0, 1, 2]) await expect(tiles.nth(index).locator('canvas'), `page ${index + 1}`).toBeVisible();
  await expect(tiles.nth(1)).toContainText('Something on this page cannot be shown here. It stays in the file.');
  for (const index of [0, 2]) await expect(tiles.nth(index), `page ${index + 1}`).not.toContainText('cannot be shown');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
});
