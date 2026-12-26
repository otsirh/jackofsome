import { expect, pdf, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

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

test('a page that the file lists twice is there twice, also if the second place is the end', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(rawPdf('twice.pdf', { ...rawPages(['Once', 'Twice']), 2: '<< /Type /Pages /Kids [4 0 R 6 0 R 6 0 R] /Count 3 >>' }));
  await expect(page.getByRole('button', { name: /^Page \d\. / })).toHaveText(['', '', '']);
  await expect(page.getByText('This PDF is not complete')).toBeHidden();
  await page.getByRole('button', { name: 'Rotate: Page 3' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['Once', 0], ['Twice', 0], ['Twice', 90]]);
});
