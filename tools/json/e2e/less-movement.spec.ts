import { expect, test } from '@jackofsome/e2e';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('an arrow is turned at once for whoever asks for less movement', async ({ page, site }) => {
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('{"a":{"b":1}}');
  const arrow = page.locator('main li button svg').first();
  await expect(arrow).toBeVisible();
  await expect(arrow).toHaveCSS('transition-duration', '0s');
});
