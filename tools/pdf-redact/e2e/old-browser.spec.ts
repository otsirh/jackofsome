import { ageBrowser, expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a page with a box on it becomes a picture in an old browser', async ({ page, site, looks }) => {
  await ageBrowser(page);
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', [{ text: [{ text: 'Maria', x: 160, y: 100, size: 20 }] }, 'Rent: 500']));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [150, 78], [300, 108], 595);

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
  expect((await looks.pdf(saved)).part({ x: 152, y: 80, width: 146, height: 26 })).toLookLike('#000000', { within: 0 });
});
