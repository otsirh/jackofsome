import { expect, pdf, test } from '@jackofsome/e2e';

test('Undo works from the language menu', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Box' }).click();
  const box = page.getByRole('application', { name: 'Box' });
  await expect(box).toHaveCount(1);

  // This is where the focus is after a language has been chosen.
  await site.languageMenu.focus();
  await page.keyboard.press('Control+z');
  await expect(box).toHaveCount(0);
});
