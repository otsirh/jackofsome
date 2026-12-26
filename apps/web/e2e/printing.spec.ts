import { expect, test } from '@jackofsome/e2e';

test('the home page is printed without what only a screen has', async ({ page, site }) => {
  await site.open('/');
  await site.onPaper('A4', async () => {
    await expect(page.getByRole('link', { name: 'jackofsome', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Compare texts/ })).toBeVisible();
    await expect(page.locator('.dropzone')).toBeHidden();
    await expect(site.languageMenu).toBeHidden();
  });
});

test('paper is white with dark letters, also when the system is dark', async ({ page, site }) => {
  await site.open('/diff', { scheme: 'dark' });
  await site.onPaper('A4', async () => {
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(20, 32, 42)');
  });
});
