import { expect, heic, HEIC_DECODER, loseFiles, png, quarters, test, textFile, withoutHeic, type Page } from '@jackofsome/e2e';

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');
const photo = heic('IMG_0001.heic', 320, 240, COLORS);
const drawing = png('drawing.png', 600, 400);

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
/** Tells the photo from the drawing. */
const widthToHeight = (page: Page) => canvas(page).evaluate(({ clientWidth, clientHeight }) => clientWidth / clientHeight);
const message = (page: Page) => page.getByRole('alert');
const OFFLINE = 'There is no connection. We will try again as soon as it is back.';

test.beforeEach(({ page }) => withoutHeic(page));

test.describe('without a connection', () => {
  test.beforeEach(({ site, browserName }) => {
    // Firefox says nothing of it.
    if (browserName !== 'firefox') site.expectError(/^console\.error: Failed to load resource/);
  });

  test('a HEIC photo is not blamed, and opens by itself once the connection is back', async ({ page, site, context, looks }) => {
    await site.open('/annotate');
    await context.setOffline(true);
    await site.drop(photo);
    await expect(message(page)).toHaveText(OFFLINE);

    await context.setOffline(false);
    await expect(canvas(page)).toBeVisible();
    await expect(message(page)).toBeHidden();
    const saved = await site.download(page.getByRole('button', { name: 'Download' }));
    expect(await looks.picture(saved)).toLookLike(await looks.picture(png('expected.png', 320, 240, COLORS)), { within: 10, except: 0.03 });
  });

  test('nor is one that is to take the place of another image', async ({ page, site, context }) => {
    await site.open('/annotate');
    await site.drop(drawing);
    await expect(canvas(page)).toBeVisible();
    await context.setOffline(true);
    await site.paste(photo);
    await expect(message(page)).toHaveText(OFFLINE);

    await context.setOffline(false);
    await expect.poll(() => widthToHeight(page)).toBeCloseTo(320 / 240, 1);
    await expect(message(page)).toBeHidden();
  });

  test('a photo that waits does not come back over an image that was given after it', async ({ page, site, context }) => {
    await page.clock.install();
    await site.open('/annotate');
    await context.setOffline(true);
    await site.drop(photo);
    await expect(message(page)).toHaveText(OFFLINE);
    await site.drop(drawing);
    await expect(canvas(page)).toBeVisible();
    await expect(message(page)).toBeHidden();

    const asked: string[] = [];
    page.on('request', (request) => HEIC_DECODER.test(request.url()) && asked.push(request.url()));
    await context.setOffline(false);
    // Whoever still waited would have asked again many times by then.
    await page.clock.runFor(60_000);
    expect(asked).toEqual([]);
    expect(await widthToHeight(page)).toBeCloseTo(600 / 400, 1);
  });

  test('what was said about the image before does not stand beside a photo that waits', async ({ page, site, context }) => {
    site.expectError(/^console\.error: \w*Error: /);
    await site.open('/annotate');
    await site.drop(textFile('broken.png', 'x'));
    await expect(message(page)).toHaveText('This browser cannot open that image. Try a PNG or JPG.');
    await context.setOffline(true);
    await site.drop(photo);
    await expect(message(page)).toHaveText(OFFLINE);
  });
});

test('when only the script of the decoder is missing, the photo can be tried again', async ({ page, site }) => {
  // Some browsers add in words of their own that the home page is no script.
  site.expectError(/^(Missing file|Uncaught error|console\.error): .*\/assets\/heic\.worker-/);
  await site.open('/annotate');
  const bringBack = await loseFiles(page, /\/assets\/heic\.worker-/, 'the home page');
  await site.drop(photo);
  await expect(message(page)).toHaveText('Part of the site did not load. Check the connection and try again.');

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(canvas(page)).toBeVisible();
  await expect(message(page)).toBeHidden();
});

test('a photo that is broken is still said to be', async ({ page, site }) => {
  site.expectError(/libheif/);
  await site.open('/annotate');
  await site.drop(heic('IMG_0001.heic', 320, 240, COLORS, { spoiled: true }));
  await expect(message(page)).toHaveText('This browser cannot open that image. Try a PNG or JPG.');
});
