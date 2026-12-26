import { expect, heic, HEIC_DECODER, loseFiles, png, quarters, test, withoutHeic, type Page } from '@jackofsome/e2e';

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');
const photo = heic('IMG_0001.heic', 320, 240, COLORS);
const drawing = png('drawing.png', 300, 200, COLORS);

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const message = (page: Page) => page.getByRole('alert');
const MISSING = 'Part of the site did not load. Check the connection and try again.';

test.beforeEach(({ page }) => withoutHeic(page));

test('without a connection a HEIC photo waits, the other images do not, and it is done once the connection is back', async ({ page, site, context, looks, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/resize');
  await context.setOffline(true);
  await site.drop([photo, drawing]);
  await expect(message(page)).toHaveText('There is no connection. We will try again as soon as it is back.');
  await expect(row(page, photo.name)).toContainText('Waiting…');
  expect((await site.download(page.getByRole('button', { name: 'Download all' }))).name).toBe('drawing.jpg');

  await context.setOffline(false);
  const saved = await site.download(page.getByRole('button', { name: 'Download: IMG_0001.heic' }));
  await expect(message(page)).toBeHidden();
  expect(await looks.picture(saved)).toLookLike(await looks.picture(png('expected.png', 320, 240, COLORS)), { within: 10, except: 0.03 });
});

test('when the site does not have its decoder, the photo can be tried again', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/resize');
  const bringBack = await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop(photo);
  await expect(message(page)).toHaveText(MISSING);
  await page.getByRole('button', { name: 'Try again' }).click();
  // It was in vain, so there is something else to try.
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
  await expect(message(page)).toContainText('If you are working on something, save it before you reload.');

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toBeEnabled();
  await expect(message(page)).toBeHidden();
});

test('a photo that is taken off the list is not waited for', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/resize');
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop([photo, drawing]);
  await expect(message(page)).toHaveText(MISSING);
  await page.getByRole('button', { name: 'Remove: IMG_0001.heic' }).click();
  await expect(message(page)).toBeHidden();
});

test('a photo that is broken is still said to be', async ({ page, site }) => {
  site.expectError(/libheif/);
  await site.open('/resize');
  await site.drop(heic('IMG_0001.heic', 320, 240, COLORS, { spoiled: true }));
  await expect(row(page, photo.name).getByRole('alert')).toHaveText('This browser cannot open this image.');
});
