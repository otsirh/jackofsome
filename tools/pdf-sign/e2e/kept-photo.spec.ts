import { expect, pdf, png, test, textFile, type Locator, type Page, type Site } from '@jackofsome/e2e';

const photo = png('photo.png', 1800, 600, (x, y) => (Math.abs(x - y - 600) < 40 ? '#1c3296' : '#ffffff'));

const shown = (dialog: Locator) => dialog.getByRole('img', { name: 'Signature' });
/** How wide and how high the picture in the dialog is. */
const sizeOf = (picture: Locator) =>
  picture.evaluate((image: HTMLImageElement) => image.decode().then(() => [image.naturalWidth, image.naturalHeight]));

async function openPhotos(page: Page, site: Site): Promise<Locator> {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Photo' }).click();
  return dialog;
}

test('a photo that has gone since it was read keeps its signature, with the paper and without it', async ({ page, site }) => {
  const dialog = await openPhotos(page, site);
  const takeAway = await site.giveFromDisk(photo, dialog);
  await expect(shown(dialog)).toBeVisible();
  const ink = await sizeOf(shown(dialog));
  await takeAway();

  const background = dialog.getByRole('checkbox', { name: 'Remove the white background' });
  await background.uncheck();
  // All of the photo, but no larger than it is kept: a phone has no room for one as its camera gives it.
  await expect.poll(() => sizeOf(shown(dialog))).toEqual([1400, 467]);
  await background.check();
  await expect.poll(() => sizeOf(shown(dialog))).toEqual(ink);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('a photo that takes its time is said to be opening, and one that does not open leaves the signature before it', async ({ page, site }) => {
  site.expectError(/^console\.error: /);
  const dialog = await openPhotos(page, site);
  await site.give(photo, dialog);
  await expect(shown(dialog)).toBeVisible();

  const letGo = await site.holdNextFile();
  await site.give(textFile('broken.png', 'Not a photo'), dialog);
  await expect(dialog.getByRole('status')).toHaveText('Opening…');
  await letGo();
  await expect(dialog.getByRole('alert')).toHaveText('The photo could not be opened. Try a JPG or PNG.');
  await expect(dialog.getByRole('status')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Place signature' }).click();
  await expect(page.getByRole('application', { name: 'Signature', exact: true })).toHaveCount(1);
});
