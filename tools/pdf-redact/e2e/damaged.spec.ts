import { expect, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

test('a file that counts fewer pages than it has comes out with the pages that were shown', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(rawPdf('damaged.pdf', {
    ...rawPages([NAME, 'Rent: 500', 'Never shown']),
    2: '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 2 >>',
  }));
  await expect(page.getByRole('region', { name: /^Page \d$/ })).toHaveCount(2);
  await site.drag(page.getByRole('region', { name: 'Page 1' }), [50, 78], [300, 108], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
  // Nobody has looked at the third page, so nobody knows what is on it.
  expect(saved).not.toHold('Never shown');
  expect(saved).not.toHold(NAME);
});
