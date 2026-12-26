import { expect, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

test('a page is shown and saved although the name of a field on it is no text', async ({ page, site, looks }) => {
  await site.open('/pdf-pages');
  await site.drop(rawPdf('form.pdf', {
    ...rawPages([''], '/Annots [20 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R] >> >>',
    5: stream('0 0.5 0 rg 0 421 595 421 re f'),
    20: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T null /V (500) /Rect [0 0 595 421] /AP << /N 21 0 R >> >>',
    21: stream('1 0 0 rg 0 0 595 421 re f', '/Type /XObject /Subtype /Form /BBox [0 0 595 421]'),
  }));
  const tile = page.getByRole('button', { name: 'Page 1. ' });
  const picture = tile.locator('canvas');
  await expect(picture).toBeVisible();
  await expect(tile).toHaveText('');
  const small = await looks.screen(picture);
  expect(small.at(small.width / 2, small.height / 4)).toBeColor('#008000');
  expect(small.at(small.width / 2, (small.height * 3) / 4)).toBeColor('#ff0000');

  const saved = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(saved.at(300, 200)).toBeColor('#008000');
  expect(saved.at(300, 650)).toBeColor('#ff0000');
});
