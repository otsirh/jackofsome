import { expect, png, test } from '@jackofsome/e2e';

test('an archive that is being made when its tool is left does not come later', async ({ page, site }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  await expect(button('Download all')).toBeEnabled();
  // From here on nothing but the archive reads the images.
  const letGo = await site.holdNextFile();
  await button('Download all').click();
  await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByRole('link', { name: 'Resize and convert images' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Drop images here')).toBeVisible();
  await letGo();
  // By the time that this one is ready, the archive would have come.
  await site.drop(png('three.png', 60, 40));
  const saved = await site.download(button('Download'));
  expect(saved.name).toBe('three.jpg');
});
