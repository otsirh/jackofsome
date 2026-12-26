import { expect, heic, HEIC_DECODER, loseFiles, png, test, withoutHeic, type Page } from '@jackofsome/e2e';

const photo = heic('IMG_0001.heic', 320, 240);

const tile = (page: Page, number: number) => page.getByRole('button', { name: `Page ${number}. ` });
const message = (page: Page) => page.getByRole('alert');

test.beforeEach(({ page }) => withoutHeic(page));

test('without a connection a HEIC photo is not blamed, and once it is back, comes before what was given after it', async ({ page, site, context, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-pages');
  await context.setOffline(true);
  await site.drop(photo);
  await expect(message(page)).toHaveText('There is no connection. We will try again as soon as it is back.');
  await site.drop(png('drawing.png', 300, 200));

  await context.setOffline(false);
  await expect(tile(page, 2)).toHaveAccessibleName('Page 2. drawing.png');
  await expect(tile(page, 1)).toHaveAccessibleName('Page 1. IMG_0001.heic');
  await expect(message(page)).toBeHidden();
});

test('whoever leaves hears no more of a photo that waited', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/pdf-pages');
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop(photo);
  await expect(message(page)).toHaveText('Part of the site did not load. Check the connection and try again.');
  await page.getByRole('link', { name: 'jackofsome' }).click();
  // It says from the start what is waited for.
  await page.getByRole('link', { name: 'Mark up an image' }).click();
  await expect(page).toHaveTitle('Mark up an image · jackofsome');
  await expect(page.locator('.tool main')).toBeVisible();
  await expect(message(page)).toBeHidden();
});

test('a photo that is broken is still said to be', async ({ page, site }) => {
  site.expectError(/libheif/);
  await site.open('/pdf-pages');
  await site.drop(heic('IMG_0001.heic', 320, 240, '#ffffff', { spoiled: true }));
  await expect(message(page)).toHaveText('IMG_0001.heic: This browser cannot open that image. Try a JPG or PNG.');
});
