import { expect, test } from '@jackofsome/e2e';

test('the home page leads to whose work the site is made of', async ({ page, site }) => {
  await site.open('/');
  await page.getByRole('link', { name: 'Open-source licenses' }).click();
  await expect(page).toHaveURL('/licenses.txt');
  // It is a plain text, and the browser shows it by itself.
  const list = page.locator('pre');
  await expect(list).toBeVisible();
  await expect(list).toContainText('HEIC photos are opened with libheif');
  // With the wrong encoding he would be somebody else.
  await expect(list).toContainText('Copyright (c) 2021 Björn Ottosson');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Drop a file, get it done' })).toBeVisible();
});
