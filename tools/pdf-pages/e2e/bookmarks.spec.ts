import { expect, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

/** Where a page has its text. The pages of a file are its objects 4, 6, 8 and so on. */
const to = (page: number, left = 60) => `/Dest [${2 + 2 * page} 0 R /XYZ ${left} 762 null]`;
const view = ['XYZ', 60, 762, null];
const catalog = '<< /Type /Catalog /Pages 2 0 R /Outlines 20 0 R >>';
const downloadPdf = (page: Page) => page.getByRole('button', { name: 'Download PDF' });

const SECRET = 'What everybody earns';
const manual = rawPdf('manual.pdf', {
  ...rawPages(['Cover', 'Salaries', 'Assembly', 'Care']),
  1: catalog,
  20: '<< /Type /Outlines /First 21 0 R /Last 24 0 R /Count 3 >>',
  21: `<< /Title (Cover) /Parent 20 0 R /Next 22 0 R ${to(1)} >>`,
  22: `<< /Title (${SECRET}) /Parent 20 0 R /Prev 21 0 R /Next 24 0 R /First 23 0 R /Last 23 0 R /Count -1 ${to(2)} >>`,
  23: `<< /Title (Putting it together) /Parent 22 0 R ${to(3)} >>`,
  24: `<< /Title (Care) /Parent 20 0 R /Prev 22 0 R ${to(4)} >>`,
});

test('bookmarks lead to the pages that are left, wherever those are now, and nothing is left of the others', async ({ page, site }) => {
  expect(manual).toHold(SECRET);
  await site.open('/pdf-pages');
  await site.drop(manual);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  await page.getByRole('button', { name: 'Move later: Page 1' }).click();
  const shorter = await site.download(downloadPdf(page));
  expect((await readPdf(shorter)).bookmarks).toEqual([{ text: 'Cover', page: 2, view }, { text: 'Putting it together', page: 1, view }, { text: 'Care', page: 3, view }]);
  expect(shorter).not.toHold(SECRET);

  for (const _ of ['moved', 'deleted']) await page.getByRole('button', { name: 'Undo' }).click();
  const whole = await site.download(downloadPdf(page));
  expect((await readPdf(whole)).bookmarks).toEqual((await readPdf(manual)).bookmarks);

  await page.getByRole('button', { name: /^Page 4\. / }).click();
  await page.getByRole('button', { name: 'Keep only selected' }).click();
  const single = await site.download(downloadPdf(page));
  expect((await readPdf(single)).bookmarks).toEqual([{ text: 'Care', page: 1, view }]);
});

/** A double page that a program has cut in two. Each half has all that was on it, and shows one side. */
const half = (left: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${left} 0 ${left + 595} 842] /Resources 3 0 R /Contents 5 0 R >>`;
const spread = rawPdf('spread.pdf', {
  ...rawPages(['', '', 'Terms']),
  1: catalog,
  4: half(0),
  5: stream(`BT /F1 20 Tf 60 742 Td (${SECRET}) Tj 595 0 Td (Price list) Tj ET`),
  6: half(595),
  20: '<< /Type /Outlines /First 21 0 R /Last 23 0 R /Count 3 >>',
  21: `<< /Title (${SECRET}) /Parent 20 0 R /Next 22 0 R ${to(1)} >>`,
  22: `<< /Title (Price list) /Parent 20 0 R /Prev 21 0 R /Next 23 0 R ${to(2, 655)} >>`,
  23: `<< /Title (Terms) /Parent 20 0 R /Prev 22 0 R ${to(3)} >>`,
});

test('a bookmark leads to the picture that its page was saved as, and to the same place on it', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(spread);
  await page.getByRole('button', { name: 'Delete: Page 1' }).click();
  await downloadPdf(page).click();
  const saved = await site.download(page.getByRole('button', { name: 'Save as a picture' }));
  expect((await readPdf(saved)).bookmarks).toEqual([{ text: 'Price list', page: 1, view }, { text: 'Terms', page: 2, view }]);
  expect(saved).not.toHold(SECRET);
});
