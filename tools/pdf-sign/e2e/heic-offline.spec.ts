import { expect, heic, HEIC_DECODER, loseFiles, pdf, test, textFile, withoutHeic, type Page, type Site } from '@jackofsome/e2e';

/** Blue ink on paper: a photo of a signature. */
const photo = heic('signature.heic', 320, 160, (x, y) => (x > 60 && x < 260 && Math.abs(y - 80 - 30 * Math.sin(x / 20)) < 5 ? '#1c3296' : '#f4f2ec'));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your signature' });
const message = (page: Page) => page.getByRole('alert');
const MISSING = 'Part of the site did not load. Check the connection and try again.';

test.beforeEach(({ page }) => withoutHeic(page));

async function openPhotoTab(page: Page, site: Site) {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', ['Form']));
  await page.getByRole('button', { name: 'Signature' }).click();
  await dialog(page).getByRole('tab', { name: 'Photo' }).click();
}

test('without a connection a photo of a signature is not blamed, and is there once the connection is back', async ({ page, site, context, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  await openPhotoTab(page, site);
  await context.setOffline(true);
  await site.give(photo, dialog(page));
  // The only one there is, and not on the page behind the dialog, which is out of reach.
  await expect(message(page)).toHaveText('There is no connection. We will try again as soon as it is back.');
  await expect(dialog(page).getByRole('alert')).toBeVisible();

  await context.setOffline(false);
  await expect(dialog(page).getByRole('img', { name: 'Signature' })).toBeVisible();
  await expect(message(page)).toBeHidden();
  await dialog(page).getByRole('button', { name: 'Place signature' }).click();
  await expect(dialog(page)).toBeHidden();
});

test('what was said about the photo before does not stand beside one that waits', async ({ page, site }) => {
  site.expectError(/^console\.error: \w*Error: /);
  site.expectError(/^Missing file: .*\/assets\//);
  await openPhotoTab(page, site);
  await site.give(textFile('broken.png', 'x'), dialog(page));
  await expect(message(page)).toHaveText('The photo could not be opened. Try a JPG or PNG.');
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.give(photo, dialog(page));
  await expect(message(page)).toHaveText(MISSING);
});

test('a photo is not waited for any more once the dialog is closed', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await openPhotoTab(page, site);
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.give(photo, dialog(page));
  await expect(message(page)).toHaveText(MISSING);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(message(page)).toBeHidden();
});

test('a photo that is broken is still said to be', async ({ page, site }) => {
  site.expectError(/libheif/);
  await openPhotoTab(page, site);
  await site.give(heic('signature.heic', 320, 160, '#f4f2ec', { spoiled: true }), dialog(page));
  await expect(message(page)).toHaveText('The photo could not be opened. Try a JPG or PNG.');
});
