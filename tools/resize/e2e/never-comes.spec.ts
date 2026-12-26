import { expect, png, test, type Page } from '@jackofsome/e2e';

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

test('a photo that never comes holds up nobody once it is taken off the list', async ({ page, site }) => {
  await site.open('/resize');
  // As if it first had to come from iCloud, without a connection.
  await site.holdNextFile();
  await site.drop([png('far.png', 300, 200), png('here.png', 120, 80)]);
  await expect(row(page, 'far.png')).toContainText('Working…');
  await expect(row(page, 'here.png')).toContainText('Waiting…');

  await page.getByRole('button', { name: 'Remove: far.png' }).click();
  await expect(page.getByRole('listitem').locator('bdi')).toHaveText(['here.png']);
  const saved = await site.download(page.getByRole('button', { name: 'Download', exact: true }));
  expect(saved.name).toBe('here.jpg');
});
