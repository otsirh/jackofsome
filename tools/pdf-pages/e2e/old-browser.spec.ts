import { ageBrowser, expect, jpeg, pdf, readPdf, test } from '@jackofsome/e2e';

test('a locked PDF and a photo are put together in an old browser', async ({ page, site }) => {
  await ageBrowser(page);
  await site.open('/pdf-pages');
  await site.drop([await pdf('contract.pdf', ['First', 'Second'], { password: 'secret' }), jpeg('photo.jpg', 400, 300, '#c03030')]);
  await page.getByRole('textbox', { name: 'Password' }).fill('secret');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', { name: 'Rotate: Page 2' }).click();

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90], ['', 0]]);
});
