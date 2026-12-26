import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

test('a smaller file is made also when the one on the disk is gone by then', async ({ page, site }) => {
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"","unit":"kb"}' } });
  // One page, and 20 kB of an older one that was left in the file.
  const takeAway = await site.giveFromDisk(rawPdf('contract.pdf', { ...rawPages(['Contract']), 6: stream('Old '.repeat(5000)) }));
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();
  await takeAway();

  await page.getByRole('main').getByRole('textbox').fill('10');
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toMatch(/^contract/);
  expect(saved.bytes.length).toBeLessThanOrEqual(10_000);
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Contract']);
});
