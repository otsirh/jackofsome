import { expect, pdf, rawPages, rawPdf, readPdf, test, type Page } from '@jackofsome/e2e';

const WIDTH = 595;

/** Three pages, and the first two of them are one and the same. */
const application = () => pdf('application.pdf', [
  {
    text: 'Application',
    draw: (page, { doc, font }) => {
      doc.getForm().createTextField('Name').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font });
      const answer = doc.getForm().createRadioGroup('Answer');
      answer.addOptionToPage('yes', page, { x: 100, y: 642, width: 14, height: 14 });
      answer.addOptionToPage('no', page, { x: 140, y: 642, width: 14, height: 14 });
    },
  },
  { text: 'Last page', draw: (_, { doc }) => doc.catalog.insertLeafNode(doc.getPage(0).ref, 1) },
]);

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

test('what is put on a page that the file lists twice is in one place, and what is filled in on it is in both', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await application());
  // Whoever fills in a form sees it first. Until then the page is still being put together.
  await paper(page, 2).scrollIntoViewIfNeeded();
  await expect(paper(page, 2).locator('canvas')).toBeVisible();
  await paper(page, 2).getByRole('textbox', { name: 'Name' }).fill('Maria');
  await paper(page, 2).getByRole('radio', { name: 'Answer' }).nth(1).check();
  // The form is one, and the screen says so before the file does.
  await expect(paper(page, 1).getByRole('textbox', { name: 'Name' })).toHaveValue('Maria');
  await expect(paper(page, 1).getByRole('radio', { name: 'Answer' }).nth(1)).toBeChecked();
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(paper(page, 2).locator('[data-tool]'), [120, 400], WIDTH);
  await page.keyboard.type('Copy');
  await page.keyboard.press('Escape');

  const { pages } = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(pages.map(({ items }) => items.map(({ text }) => text))).toEqual([['Application'], ['Application', 'Copy'], ['Last page']]);
  const filled = [['Name', 'Maria'], ['Answer', 'no'], ['Answer', 'no']];
  expect(pages.map(({ annotations }) => annotations.map(({ field, value }) => [field, value]))).toEqual([filled, filled, []]);
});

test('a page that the file lists twice can be signed in one place only, also if the second one is the end', async ({ page, site }) => {
  await site.open('/pdf-sign');
  // pdf.js by itself takes such a list for one that goes in circles.
  await site.drop(rawPdf('twice.pdf', { ...rawPages(['Once', 'Twice']), 2: '<< /Type /Pages /Kids [4 0 R 6 0 R 6 0 R] /Count 3 >>' }));
  await expect(page.getByRole('region', { name: /^Page \d$/ })).toHaveCount(3);
  await expect(page.getByText('This PDF is not complete')).toBeHidden();
  await site.clickAt(paper(page, 3), [120, 300], WIDTH);
  await page.keyboard.type('Signed');
  await page.keyboard.press('Escape');
  const { pages } = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(pages.map(({ items }) => items.map(({ text }) => text))).toEqual([['Once'], ['Twice'], ['Twice', 'Signed']]);
});
