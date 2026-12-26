import { expect, heic, HEIC_DECODER, loseFiles, pdf, png, readPdf, test, withoutHeic, type Page } from '@jackofsome/e2e';

const photo = heic('IMG_0001.heic', 320, 240);
const drawing = png('drawing.png', 300, 200);
const contract = () => pdf('contract.pdf', ['First', 'Second']);

const tile = (page: Page, number: number) => page.getByRole('button', { name: `Page ${number}. ` });
/** The pages in the order they are shown, each with its number and where it comes from. */
const pages = (page: Page) => page.getByRole('listitem');
/** By its whole name: "Delete" is for all the chosen pages, and "Delete: Page 1" for one. */
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const message = (page: Page) => page.getByRole('alert');
const MISSING = 'Part of the site did not load. Check the connection and try again.';

test.beforeEach(({ page }) => withoutHeic(page));

test('without a connection a HEIC photo is not blamed, and once it is back, comes before what was given after it', async ({ page, site, context, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-pages');
  await context.setOffline(true);
  await site.drop(photo);
  await expect(message(page)).toHaveText('There is no connection. We will try again as soon as it is back.');
  await site.drop(drawing);

  await context.setOffline(false);
  await expect(tile(page, 2)).toHaveAccessibleName('Page 2. drawing.png');
  await expect(tile(page, 1)).toHaveAccessibleName('Page 1. IMG_0001.heic');
  await expect(message(page)).toBeHidden();
});

test('what is given after a HEIC photo does not wait for its decoder, not even without a connection', async ({ page, site, context, browserName }) => {
  // Firefox says nothing of it.
  if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-pages');
  await context.setOffline(true);
  await site.drop([photo, drawing]);
  await expect(pages(page)).toHaveText(['1 drawing.png']);
  await expect(message(page)).toHaveText('There is no connection. We will try again as soon as it is back.');

  await context.setOffline(false);
  await expect(pages(page)).toHaveText(['1 IMG_0001.heic', '2 drawing.png']);
});

test('where only the decoder never comes, the other files can be saved without the photo', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/pdf-pages');
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop([photo, drawing, await contract()]);
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 contract.pdf, p. 1', '3 contract.pdf, p. 2']);
  await expect(message(page)).toHaveText(MISSING);
  const saved = await readPdf(await site.download(button(page, 'Download PDF')));
  expect(saved.pages.map(({ text }) => text)).toEqual(['', 'First', 'Second']);
});

test('a photo that comes late goes where it was given, also in what undo and redo bring back', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/pdf-pages');
  const bringBack = await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop([drawing, photo, await contract()]);
  await button(page, 'Delete: Page 2').click();
  await button(page, 'Rotate: Page 2').click();
  await button(page, 'Undo').click();
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 contract.pdf, p. 2']);

  bringBack();
  await button(page, 'Try again').click();
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 IMG_0001.heic', '3 contract.pdf, p. 2']);
  await expect(message(page)).toBeHidden();
  await button(page, 'Undo').click();
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 IMG_0001.heic', '3 contract.pdf, p. 1', '4 contract.pdf, p. 2']);
  // It was among the files that the work began with, and is nothing to undo.
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click({ clickCount: 2 });
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 IMG_0001.heic', '3 contract.pdf, p. 2']);
  await expect(pages(page).nth(2).locator('[style*="rotate"]')).toHaveCSS('rotate', '90deg');
});

test('whoever gives the photo once more has its decoder asked for once more', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/pdf-pages');
  const bringBack = await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop([drawing, photo]);
  await expect(message(page)).toHaveText(MISSING);
  bringBack();
  await site.pick(photo, button(page, 'Add files'));
  await expect(pages(page)).toHaveText(['1 drawing.png', '2 IMG_0001.heic', '3 IMG_0001.heic']);
  await expect(message(page)).toBeHidden();
});

test('whoever leaves hears no more of a photo that waited', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/assets\//);
  await site.open('/pdf-pages');
  await loseFiles(page, HEIC_DECODER, 'the home page');
  await site.drop(photo);
  await expect(message(page)).toHaveText(MISSING);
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
