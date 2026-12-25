import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a page that the file lists twice is turned in one place only, and may come last', async ({ page, site }) => {
  await site.open('/pdf-pages');
  // Three pages, and the first two of them are one and the same.
  await site.drop(await pdf('twice.pdf', ['Twice', { text: 'Once', draw: (_, { doc }) => doc.catalog.insertLeafNode(doc.getPage(0).ref, 1) }]));
  await page.getByRole('button', { name: 'Rotate: Page 1' }).click();
  await page.getByRole('button', { name: 'Move earlier: Page 3' }).click();
  await page.getByRole('button', { name: 'Move earlier: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['Once', 0], ['Twice', 90], ['Twice', 0]]);
});
