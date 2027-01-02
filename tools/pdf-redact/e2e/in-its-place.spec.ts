import { expect, rawPages, rawPdf, readPdf, test, type Locator, type Page, type Place, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;

const contract = rawPdf('contract.pdf', rawPages(['Maria Petrova', 'BG80 9661 1020', ...Array.from({ length: 10 }, (_, index) => `Page ${index + 3}`)]));
/** From one corner to the other of what stands on each page. */
const TEXT: [Place, Place] = [[55, 78], [250, 108]];

const paper = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true });
const download = (page: Page) => page.getByRole('button', { name: 'Download PDF' });
/** The message above the pages. It has the place to itself until something else is said there. */
const ready = (page: Page) => page.getByRole('status').filter({ hasText: 'Downloaded and checked' });
/** The short one that floats over the page the person is at. */
const floating = (page: Page) => page.locator('.notice-unseen');

/** Where a box lies on its page, in points. */
async function placeOf(box: Locator, on: Locator) {
  const [inner, outer] = [(await box.boundingBox())!, (await on.boundingBox())!];
  const scale = outer.width / WIDTH;
  return { x: (inner.x - outer.x) / scale, y: (inner.y - outer.y) / scale, width: inner.width / scale, height: inner.height / scale };
}

/** Longer than a page takes to move by itself. */
const settle = (page: Page) => page.waitForTimeout(1000);

test('a box that is drawn while the file is made stays where it was drawn, and covers that in the next file', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), ...TEXT, WIDTH);
  const letGo = await site.holdNextFile();
  await download(page).click();
  let first: TestFile;
  await site.drag(paper(page, 2), ...TEXT, WIDTH, async () => {
    first = await site.download(letGo);
    await settle(page);
  });
  const box = paper(page, 2).getByRole('application', { name: 'Box' });
  // Two points are about a pixel on a phone.
  expect(await placeOf(box, paper(page, 2))).toBeNear({ x: 55, y: 78, width: 195, height: 30 }, 2);

  // It is not in the file that is ready, and the person hears of that without being taken away from there.
  await expect(floating(page)).toContainText('without your latest changes');
  await expect(box).toBeInViewport({ ratio: 1 });
  const texts = async (file: TestFile) => (await readPdf(file)).pages.slice(0, 3).map(({ text }) => text);
  expect(await texts(first!)).toEqual(['', 'BG80 9661 1020', 'Page 3']);
  expect(await texts(await site.download(download(page)))).toEqual(['', '', 'Page 3']);
});

test('whoever has gone on to another page stays there, and hears that the file is ready', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), ...TEXT, WIDTH);
  const letGo = await site.holdNextFile();
  await download(page).click();
  // A click draws nothing.
  await site.clickAt(paper(page, 12), [100, 100], WIDTH);
  const before = (await paper(page, 12).boundingBox())!;
  await site.download(letGo);
  await expect(floating(page)).toContainText('Downloaded and checked');
  await settle(page);
  expect(await paper(page, 12).boundingBox()).toBeNear(before);
  await expect(ready(page)).not.toBeInViewport();

  await floating(page).getByRole('button', { name: 'Show' }).click();
  await expect(ready(page)).toBeInViewport({ ratio: 1 });
  await expect(ready(page)).toBeFocused();
  await expect(floating(page)).toHaveCount(0);
});

test('whoever has done nothing since then is led to what came of it', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page, 12), ...TEXT, WIDTH);
  await site.download(download(page));
  await expect(ready(page)).toBeInViewport({ ratio: 1 });
  await expect(floating(page)).toHaveCount(0);

  // A mistake is no different. It is said at the top as well.
  await paper(page, 12).scrollIntoViewIfNeeded();
  site.expectError(/^console\.error: Error: No room for a file$/);
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = () => {
      throw new Error('No room for a file');
    };
  });
  await page.waitForTimeout(1100);
  await download(page).click();
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

test('a press stops the page on its way to a message', async ({ page, site }) => {
  test.skip(process.platform === 'win32', 'Windows on a server animates nothing, and the page is there at once');
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page, 12), ...TEXT, WIDTH);
  // Safari takes a fifth of a second for the whole way. A press from out here can take as long, so the page presses by itself.
  const isPressed = await page.evaluateHandle(() => {
    const start = scrollY;
    const isPressed = new Promise<boolean>((resolve) => {
      addEventListener('scroll', function press() {
        if (scrollY > start - 50) return;
        removeEventListener('scroll', press);
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', buttons: 1 }));
        resolve(true);
      });
    });
    return { isPressed };
  });
  await site.download(() => download(page).press('Enter'));
  await isPressed.evaluate(({ isPressed }) => isPressed);
  // Firefox is ahead of what the page itself knows, and goes back to that at first.
  await page.waitForTimeout(300);
  const at = await page.evaluate(() => scrollY);
  await settle(page);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(at, 0);
  await expect(ready(page)).not.toBeInViewport();
});

test('a message that goes away does not take the pages with it', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), ...TEXT, WIDTH);
  for (const scrolled of [0, 60]) {
    await site.download(download(page));
    await expect(ready(page)).toBeInViewport({ ratio: 1 });
    await settle(page);
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), scrolled);
    const { x, y } = (await paper(page).boundingBox())!;
    // Of the page there is only the top in the window. Safari scrolls after a mouse that goes below that with its button down.
    const left = x + 60 + 3 * scrolled;
    await page.mouse.move(left, y + 40);
    await page.mouse.down();
    await page.mouse.move(left + 100, y + 10, { steps: 5 });
    await page.mouse.up();
    await expect(ready(page)).toHaveCount(0);
    expect(await paper(page).boundingBox(), `${scrolled} pixels from the top`).toBeNear({ x, y });
    await page.waitForTimeout(1100);
  }
});

test('everyone can read that there is a message, and get to it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), ...TEXT, WIDTH);
  const letGo = await site.holdNextFile();
  await download(page).click();
  await site.clickAt(paper(page, 12), [100, 100], WIDTH);
  await site.download(letGo);
  // In the first moment a press goes through it, and the check of the colours finds what lies under it as well.
  await expect(floating(page)).toHaveCSS('pointer-events', 'auto');
  await site.expectAccessible();
  await expect(floating(page)).toBeVisible();
});
