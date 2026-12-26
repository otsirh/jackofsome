import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

const LIMIT = { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } };

/** Two pages, and 20 kB that nothing in the file leads to, so that there is something to take away. */
const damaged = (objects: Record<number, string>) => rawPdf('damaged.pdf', { ...rawPages(['First', 'Second']), 8: stream('0'.repeat(20_000)), ...objects });

test('a file comes out with its own pages, and not with those of an old list that is still in it', async ({ page, site }) => {
  await site.open('/pdf-compress', LIMIT);
  await site.drop(damaged({
    // The catalog does not say that it is one. The old one does.
    1: '<< /Pages 2 0 R >>',
    9: '<< /Type /Catalog /Pages 10 0 R >>', 10: '<< /Type /Pages /Kids [11 0 R] /Count 1 >>', 11: '<< /Type /Page /Parent 10 0 R /MediaBox [0 0 595 842] >>',
  }));
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['First', 'Second']);
});

test('a page comes out as it is in the file, and not as another version of it that the list of contents does not lead to', async ({ page, site }) => {
  await site.open('/pdf-compress', LIMIT);
  // The second page is there once more, turned. pdf-lib by itself would take the last one that it meets.
  await site.drop(damaged({ 9: 'null\nendobj\n6 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 7 0 R /Rotate 90 >>' }));
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 0]]);
});

test('a new file is not handed over if it has a page that the file does not show', async ({ page, site }) => {
  site.expectError(/The new file has other pages/);
  await site.open('/pdf-compress', LIMIT);
  // It lists one page more than it counts, and its second page does not say that it is one. So the last page would come out too.
  await site.drop(damaged({
    2: '<< /Type /Pages /Kids [4 0 R 6 0 R 9 0 R] /Count 2 >>',
    6: '<< /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 7 0 R >>',
    9: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  }));
  await expect(page.getByText('The file could not be made smaller. If it opens in another program, print it to PDF from there')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download' })).toBeDisabled();
});
