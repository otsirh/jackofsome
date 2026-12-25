import { expect, pdf, test } from '@jackofsome/e2e';

test('a name that is too long is cut before its ending', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf(`${'д'.repeat(251)}.pdf`, ['Page']));
  await page.getByRole('button', { name: 'Rotate: Page 1' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  // As many letters as fit in 230 bytes: a Cyrillic one takes two.
  expect(saved.name).toBe(`${'д'.repeat(110)}-pages.pdf`);
});

test('a file without a name gets one, and what has no place in a name goes out of it', async ({ page, site }) => {
  await site.open('/pdf-pages');
  // The mark in the last one has what follows it read from right to left, so that a program passes for a document.
  await site.drop([await pdf('.pdf', ['First']), await pdf('line\nbreak.pdf', ['Second']), await pdf('invoice\u202Efdp.exe.pdf', ['Third'])]);
  const names: string[] = [];
  for (let count = 0; count < 3; count++) {
    names.push((await site.download(page.getByRole('button', { name: 'Download PDF' }))).name);
    // The new file is named after the one its first page is from, so without that page it is named after the next.
    await page.getByRole('button', { name: 'Delete: Page 1' }).click();
  }
  expect(names).toEqual(['file-pages.pdf', 'line break-pages.pdf', 'invoicefdp.exe-pages.pdf']);
});
