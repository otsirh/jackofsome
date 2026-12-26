import { expect, rawPages, rawPdf, readPdf, test, type Page } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

test('a name on a page that the file lists twice is covered in both places, also if the second one is the end', async ({ page, site }) => {
  await site.open('/pdf-redact');
  // pdf.js by itself takes such a list for one that goes in circles.
  await site.drop(rawPdf('contract.pdf', { ...rawPages(['Rent: 500', NAME]), 2: '<< /Type /Pages /Kids [4 0 R 6 0 R 6 0 R] /Count 3 >>' }));
  await expect(page.getByRole('region', { name: /^Page \d$/ })).toHaveCount(3);
  await expect(page.getByText('This PDF is not complete')).toBeHidden();
  await site.drag(paper(page, 3), [50, 78], [300, 108], 595);
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('The same text is in other places too');
  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 1');

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await expect(page.getByRole('status')).toContainText('2 pages are now pictures');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Rent: 500', '', '']);
  expect(saved).not.toHold('Petrova');
});
