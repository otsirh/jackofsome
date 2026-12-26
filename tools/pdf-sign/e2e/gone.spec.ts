import { expect, pdf, png, test } from '@jackofsome/e2e';

test('a photo of a signature that could not be read can be chosen again', async ({ page, site, browserName }) => {
  // Safari notes it in the console by itself when a file is not there.
  if (browserName === 'webkit') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  const photo = png('photo.png', 300, 100, (x, y) => (Math.abs(x - y * 2) < 8 ? '#1c3296' : '#ffffff'));

  const letGo = await site.holdNextFile();
  const takeAway = await site.giveFromDisk(photo, dialog);
  await takeAway();
  await letGo();
  await expect(dialog.getByRole('alert')).toContainText('The file could not be read.');

  // The stick is in again.
  await site.giveFromDisk(photo, dialog);
  await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
