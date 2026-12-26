import { expect, pdf, test } from '@jackofsome/e2e';

test('on a narrow phone no button of the dialog is cut off, however long its text is', async ({ page, site }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await site.open('/pdf-sign', { lang: 'de' });
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Unterschrift', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deine Unterschrift' });
  for (const name of ['Abbrechen', 'Unterschrift einfügen']) {
    await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
});
