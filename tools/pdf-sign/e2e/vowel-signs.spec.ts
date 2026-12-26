import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

const WIDTH = 595;

// Where each sign is drawn is in `test/reading.test.ts`, and that every text can be laid out in `test/layout.test.ts`.
test('a name that ends in a sign on the word for God is saved in a field, in a text and in a date', async ({ page, site }) => {
  const name = 'عبد اللّٰهِ';
  await site.open('/pdf-sign');
  // Two pages, because pdf.js takes the sign at the end of a line for a part of the text before it on the same page.
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc, font }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 100, y: 682, width: 300, height: 30, font }),
  }, {}]));
  const layer = (number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true }).locator('[data-tool]');
  await page.getByRole('textbox', { name: 'name' }).fill(name);
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(layer(1), [300, 300], WIDTH);
  await page.keyboard.insertText(name);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Date' }).click();
  await site.clickAt(layer(2), [300, 100], WIDTH);
  await layer(2).locator('[data-item]').press('Enter');
  await page.getByRole('textbox', { name: 'Text' }).fill(name);
  await page.keyboard.press('Escape');

  const { pages } = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(pages[0]!.annotations[0]).toMatchObject({ field: 'name', value: name });
  expect(pages.map(({ text }) => text)).toEqual([name, name]);
});
