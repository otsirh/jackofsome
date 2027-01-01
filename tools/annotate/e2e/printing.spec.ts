import { ageBrowser, expect, png, readPdf, test, textFile, type Page } from '@jackofsome/e2e';

const RED = '#e0261b';
const EDGE = '#1f62e0';
/** Blue at the edge, so that it can be seen on paper whether all of the picture is there. */
const framed = (width: number, height: number) => (x: number, y: number) =>
  x < 12 || y < 12 || x >= width - 12 || y >= height - 12 ? EDGE : '#ffffff';

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });

test.describe('printed', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test print');

  test('the picture stands alone on one sheet with its marks, whole and no larger than it is', async ({ page, site, looks }) => {
    for (const [name, width, height, shown] of [
      // In points, of which a sheet is 595 by 842. Two of the margins that the test leaves are 57.
      ['small', 400, 300, { width: 300, height: 225 }],
      ['wide', 3000, 1000, { width: 539, height: 180 }],
      ['tall', 600, 3000, { width: 157, height: 785 }],
    ] as const) {
      await site.open('/annotate');
      await site.drop(png(`${name}.png`, width, height, framed(width, height)));
      await page.getByRole('button', { name: 'Box' }).click();
      await site.drag(canvas(page), [100, 100], [300, 200], width);

      const printed = await site.print();
      expect((await readPdf(printed)).pages.map(({ text }) => text.trim()), name).toEqual(['']);
      const sheet = await looks.pdf(printed, { scale: 2 });
      const picture = sheet.find(EDGE, 40)!;
      expect(picture, name).toBeNear({ width: shown.width * 2, height: shown.height * 2 }, 4);
      const scale = picture.width / width;
      expect(sheet.find(RED, 60), name).toBeNear({ x: picture.x + 100 * scale, y: picture.y + 100 * scale, width: 200 * scale, height: 100 * scale }, 8);
    }
  });

  test('a text that is still being typed is printed too, without its box', async ({ page, site, looks }) => {
    await site.open('/annotate');
    await site.drop(png('small.png', 400, 300));
    await page.getByRole('button', { name: 'Text' }).click();
    await site.clickAt(canvas(page), [100, 150], 400);
    await page.getByRole('textbox', { name: 'Text' }).fill('Here');
    const sheet = await looks.pdf(await site.print(), { scale: 2 });
    expect(sheet.find(RED, 60)).not.toBeNull();
    expect(sheet.find(EDGE, 60), 'the dashed line around the box').toBeNull();
  });

  /** People also print into a file. Chromium puts what is drawn at that very moment into it stroke by stroke. */
  test('what is hidden is not in the printed file, not even under what hides it', async ({ page, site }) => {
    const [shown, hidden] = ['#e7c35a', '#13579b'];
    const inFile = (color: string) => String.fromCharCode(...Buffer.from(color.slice(1), 'hex')).repeat(20);
    await site.open('/annotate');
    await site.drop(png('form.png', 400, 300, (x, y) => (x > 100 && x < 300 && y > 100 && y < 200 ? hidden : shown)));
    await page.getByRole('button', { name: 'Hide' }).click();
    await site.drag(canvas(page), [90, 90], [310, 210], 400);
    const printed = await site.print();
    expect(printed).toHold(inFile(shown));
    expect(printed).not.toHold(inFile(hidden));

    await page.getByRole('button', { name: 'Text' }).click();
    await site.clickAt(canvas(page), [20, 20], 400);
    await page.getByRole('textbox', { name: 'Text' }).fill('Here');
    const printedLater = await site.print();
    expect(printedLater, 'while a text is being typed').toHold(inFile(shown));
    expect(printedLater, 'while a text is being typed').not.toHold(inFile(hidden));
  });
});

test('after printing the work goes on, also in a browser that does not say that it is over', async ({ page, site, looks }) => {
  await site.open('/annotate');
  // So small that the canvas on the screen has the same pixels as the file.
  await site.drop(png('small.png', 360, 300));
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(canvas(page), [40, 200], 360);
  await page.getByRole('textbox', { name: 'Text' }).fill('Here');
  await page.evaluate(() => void window.dispatchEvent(new Event('beforeprint')));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(canvas(page), [100, 50], [250, 150], 360);
  const bytes = await canvas(page).evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
  }));
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(await looks.picture({ bytes }), 'the screen').toLookLike(await looks.picture(saved), { within: 0 });
});

for (const isOld of [false, true]) {
  test(`on paper there is only the picture, without what the person works with${isOld ? ', in an old browser too' : ''}`, async ({ page, site }) => {
    if (isOld) await ageBrowser(page);
    await site.open('/annotate');
    await site.drop(png('large.png', 1600, 900));
    await page.getByRole('button', { name: 'Box' }).click();
    await site.drag(canvas(page), [100, 100], [900, 500], 1600);
    await expect(page.getByRole('button', { name: 'Delete' })).toBeEnabled();
    site.expectError(/console\.error/);
    await site.drop(textFile('broken.png', 'x'), page.getByRole('main'));
    await expect(page.getByRole('alert')).toBeVisible();
    for (const format of ['A4', 'Letter'] as const) {
      await site.onPaper(format, async () => {
        const { width, height } = (await canvas(page).boundingBox())!;
        expect(width / height).toBeCloseTo(1600 / 900, 1);
        // Neither a word, nor a button, nor the corners of the box that is selected.
        await expect(page.locator('body')).toHaveText('', { useInnerText: true });
        await expect(page.locator('header, button, canvas ~ *').filter({ visible: true })).toHaveCount(0);
      });
    }
  });
}
