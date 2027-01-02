import { expect, pdf, test } from '@jackofsome/e2e';

test('Enter in the field for the name places the signature, once the input method is done with it', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  // Without a name there is nothing to place, as the button says.
  await name.press('Enter');
  await site.compose('n', 'にほん');
  await site.compose(' ', '日本');
  await site.compose('Enter', '日本');
  await expect(name).toHaveValue('日本');
  await expect(dialog).toBeVisible();

  await name.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('group', { name: 'Signature', exact: true })).toHaveCount(1);
});
