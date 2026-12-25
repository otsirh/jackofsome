import { expect, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

test('a page with a misspelled number in it comes out the way it was shown', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(rawPdf('damaged.pdf', {
    ...rawPages(['Upright', 'On its side']),
    6: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 7 0 R /Rotate 90- >>',
  }));
  await page.getByRole('button', { name: 'Move later: Page 1' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['On its side', 90], ['Upright', 0]]);
});
