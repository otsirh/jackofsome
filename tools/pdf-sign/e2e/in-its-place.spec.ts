import { expect, pdf, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;

/** The top of a page, where things are placed. */
const layer = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true }).locator('[data-tool]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Opens three pages. Arabic has a font of its own, and that does not arrive until it is let through. */
async function openContract(page: Page, site: Site): Promise<() => void> {
  let letThrough = () => {};
  const free = new Promise<void>((resolve) => (letThrough = resolve));
  await page.route(/NotoSansArabic/, (route) => free.then(() => route.continue()));
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['', '', '']));
  return letThrough;
}

/** Writes on the first page, that far from its top in points. */
async function write(page: Page, site: Site, y: number, text: string): Promise<Locator> {
  await button(page, 'Text').click();
  await site.clickAt(layer(page), [120, y], WIDTH);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  return page.getByRole('group', { name: text });
}

/** From now on no file can be handed over, and a message says so. */
async function leaveNoRoom(page: Page, site: Site) {
  site.expectError(/No room for a file/);
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = () => {
      throw new Error('No room for a file');
    };
  });
}

/** Longer than a page takes to move by itself. */
const settle = (page: Page) => page.waitForTimeout(1000);

test('a text that is dragged while a message comes lands where it is let go', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام');
  const text = await write(page, site, 100, 'Sofia');
  /** Where it is on the page, in points. */
  const place = async () => {
    const [inner, outer] = [(await text.boundingBox())!, (await layer(page).boundingBox())!];
    return { x: ((inner.x - outer.x) * WIDTH) / outer.width, y: ((inner.y - outer.y) * WIDTH) / outer.width };
  };
  await leaveNoRoom(page, site);

  await button(page, 'Download PDF').click();
  await button(page, 'Loading font…').waitFor();
  const before = await place();
  await site.drag(layer(page), [130, 100], [230, 180], WIDTH, async () => {
    letThrough();
    await button(page, 'Download PDF').waitFor();
    await settle(page);
  });
  await expect(page.getByText('The file could not be saved.').first()).toBeInViewport();
  // Two points are about a pixel on a phone.
  expect(await place()).toBeNear({ x: before.x + 100, y: before.y + 80 }, 2);
});

test('whoever is at another page by then is not taken back to a text that cannot be saved', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام 👍');
  await button(page, 'Select').click();
  await button(page, 'Download PDF').click();
  await button(page, 'Loading font…').waitFor();
  await site.clickAt(layer(page, 3), [300, 100], WIDTH);
  const before = (await layer(page, 3).boundingBox())!;
  letThrough();
  await expect(page.getByRole('alert')).toContainText('👍');
  await settle(page);
  expect(await layer(page, 3).boundingBox()).toBeNear(before);
});

test('a message that comes while somebody types is not under the keyboard of the phone', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام');
  await leaveNoRoom(page, site);
  await button(page, 'Select').click();
  await button(page, 'Download PDF').click();
  await button(page, 'Loading font…').waitFor();
  await site.clickAt(layer(page, 3), [300, 100], WIDTH);

  /** The window stays as it is, and less of it is seen. No browser lets a test open such a keyboard. */
  const openKeyboard = (height: number) => page.evaluate((height) => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: innerHeight - height });
    visualViewport!.dispatchEvent(new Event('resize'));
  }, height);
  const { height } = page.viewportSize()!;
  await openKeyboard(300);
  letThrough();
  const message = page.locator('.notice-unseen');
  await expect(message).toContainText('The file could not be saved.');
  const end = async () => {
    const box = (await message.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  expect(await end()).toBe(height - 300 - 16);
  for (const keyboard of [340, 0]) {
    await openKeyboard(keyboard);
    await expect.poll(end).toBe(height - keyboard - 16);
  }
});
