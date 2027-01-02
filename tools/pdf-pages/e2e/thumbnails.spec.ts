import { expect, pdf, png, rawPages, rawPdf, test, type Locator } from '@jackofsome/e2e';

// Nearly wide enough for a third small page beside the other two, so these are as large as they get.
test.use({ viewport: { width: 750, height: 900 }, deviceScaleFactor: 2 });

/** How many pixels are drawn for each that the screen shows. With less than one it is blurred, and with more it takes memory for nothing. */
const sharpness = (picture: Locator) => picture.evaluate((canvas: HTMLCanvasElement) => {
  const { width, height } = canvas.getBoundingClientRect();
  return { across: canvas.width / width / devicePixelRatio, down: canvas.height / height / devicePixelRatio };
});
const SHARP = { across: 1, down: 1 };

test('a small page is as sharp as the screen, however large the window makes it, and a photo is left alone', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await pdf('manual.pdf', ['Upright', { text: 'On its side', size: [842, 595] }]), png('photo.png', 600, 400)]);
  const tiles = page.getByRole('listitem');
  const photo = await tiles.nth(2).locator('img').elementHandle();
  for (const width of [750, 500, 390, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    for (const index of [0, 1]) {
      await expect.poll(() => sharpness(tiles.nth(index).locator('canvas')), `page ${index + 1} in a window ${width} pixels wide`).toBeNear(SHARP, 0.02);
    }
  }
  // Another one in its place would have to be read first, and nothing would be there until then.
  expect(await photo!.evaluate((image) => image.isConnected)).toBe(true);
});

test('a page is not drawn anew because one before it was moved, deleted or brought back', async ({ page, site }) => {
  // Here three of these browsers make some of the columns wider than the others, by a 64th of a pixel.
  await page.setViewportSize({ width: 1100, height: 900 });
  await site.open('/pdf-pages');
  await site.drop(rawPdf('manual.pdf', rawPages(Array.from({ length: 12 }, (_, index) => `Page ${index + 1}`))));
  const pictures = page.getByRole('listitem').locator('canvas');
  await expect(pictures).toHaveCount(12);
  await pictures.evaluateAll((all) => all.forEach((canvas) => canvas.setAttribute('data-first', '')));
  const first = page.locator('canvas[data-first]');
  for (const [name, left] of [['Move later: Page 1', 12], ['Delete: Page 2', 11], ['Undo', 11], ['Undo', 11]] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    // What is to be drawn in another size waits for 200 ms, until the window keeps still.
    await page.waitForTimeout(600);
    await expect(first, `after "${name}"`).toHaveCount(left);
  }
  await expect(pictures).toHaveCount(12);
});

test('of many pages only those near the screen are kept as pictures, also when the window gets another size', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(rawPdf('manual.pdf', rawPages(Array.from({ length: 60 }, (_, index) => `Page ${index + 1}`))));
  const tiles = page.getByRole('listitem');
  const [first, last] = [tiles.first().locator('canvas'), tiles.last().locator('canvas')];
  await expect(first).toBeVisible();
  await expect(last).toHaveCount(0);
  await tiles.last().scrollIntoViewIfNeeded();
  await expect(last).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(() => sharpness(last)).toBeNear(SHARP, 0.02);
  await expect(first).toHaveCount(0);
});
