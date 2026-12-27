import { expect, png, readZip, test, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Where that is said of an archive. What floats over the list only leads there. */
const outdated = (page: Page) => page.locator('[role=status]').filter({ hasText: 'The file was made without your latest changes. Download it again.' });

test('whoever changes the settings while the archive is put together hears that it is without that', async ({ page, site }) => {
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  await expect(button(page, 'Download all')).toBeEnabled();
  // From here on nothing but the archive reads the images.
  const letGo = await site.holdNextFile();
  const first = await site.download(async () => {
    await button(page, 'Download all').click();
    await button(page, 'PNG').click();
    await letGo();
  });
  expect(readZip(first).map(({ name }) => name)).toEqual(['one.jpg', 'two.jpg']);
  await expect(outdated(page)).toBeVisible();
  // With the settings from before it would be the same archive again.
  await button(page, 'JPG').click();
  await expect(outdated(page)).toHaveCount(0);

  await button(page, 'PNG').click();
  const second = await site.download(button(page, 'Download all'));
  expect(readZip(second).map(({ name }) => name)).toEqual(['one.png', 'two.png']);
  await expect(outdated(page)).toHaveCount(0);
});
