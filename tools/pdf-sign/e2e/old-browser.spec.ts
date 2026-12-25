import { ageBrowser, expect, pdf, readPdf, test } from '@jackofsome/e2e';

const form = () => pdf('form.pdf', [{
  text: 'Application',
  draw: (page, { doc, font }) => doc.getForm().createTextField('name').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font }),
}]);

test('a form is filled in and written on in an old browser', async ({ page, site }) => {
  await ageBrowser(page);
  await site.open('/pdf-sign');
  await site.drop(await form());
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]'), [120, 300], 595);
  await page.keyboard.type('Sofia');
  await page.keyboard.press('Escape');

  const { pages: [first] } = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(first!.annotations).toEqual([expect.objectContaining({ field: 'name', value: 'Мария Петрова' })]);
  expect(first!.text).toContain('Application');
  expect(first!.text).toContain('Sofia');
});
