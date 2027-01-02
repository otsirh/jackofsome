import { expect, pdf, png, test, type Hands, type Page, type Place } from '@jackofsome/e2e';

/*
 * Chromium sets off to glide when a finger leaves the glass in motion, also where nothing scrolls. The next tap then only
 * stops that, and presses nothing. It does so on Linux, on Windows and on phones. On a Mac these tests pass in any case.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

const WIDTH = 595;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** As somebody signs: the finger is still on its way when it is lifted. */
async function stroke(hands: Hands, [x, y]: Place, [toX, toY]: Place, rested?: () => Promise<unknown>): Promise<void> {
  await hands.fingers([x, y]);
  await rested?.();
  for (let step = 1; step <= 6; step++) await hands.fingers([x + ((toX - x) * step) / 6, y + ((toY - y) * step) / 6]);
  await hands.fingers();
}

test('a signature is placed with the first tap, and the next one counts as well once it has been moved', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await button(page, 'Signature').tap();
  const dialog = page.getByRole('dialog');
  await stroke(await site.hands(dialog.locator('canvas')), [40, 120], [220, 60]);
  await button(page, 'Place signature').tap();
  await expect(dialog).toBeHidden();

  const signature = page.locator('[data-item]');
  const place = async () => (await signature.boundingBox())!;
  const usual = await place();
  await stroke(await site.hands(signature), [30, 20], [60, 140]);
  await expect.poll(place).toBeNear({ y: usual.y + 120 }, 2);
  await button(page, 'Undo').tap();
  await expect.poll(place).toBeNear(usual, 1);

  await stroke(await site.hands(page.getByTitle('Resize')), [10, 10], [-70, -10]);
  await expect.poll(async () => (await place()).width).toBeLessThan(usual.width - 40);
  await button(page, 'Undo').tap();
  await expect.poll(place).toBeNear(usual, 1);
});

test('what was drawn on a picture is taken back with the first tap', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('screenshot.png', 585, 800, '#ffffff'));
  const picture = page.getByRole('img', { name: 'Image with annotations' });
  for (const tool of ['Arrow', 'Pen', 'Hide']) {
    await button(page, tool).tap();
    await stroke(await site.hands(picture), [60, 100], [260, 220]);
    await expect(page.locator('[data-shape]'), tool).toHaveCount(1);
    await button(page, 'Undo').tap();
    await expect(page.locator('[data-shape]'), tool).toHaveCount(0);
  }
});

test('so is a box that has been moved over a page', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const hands = await site.hands(page.getByRole('region', { name: 'Page 1', exact: true }), WIDTH);
  const box = page.getByRole('application', { name: 'Box' });
  const place = async () => (await box.boundingBox())!;
  // A dot shows that the finger has rested for long enough.
  await stroke(hands, [100, 100], [300, 200], () => page.locator('[class*=draft]').waitFor({ state: 'attached' }));
  const usual = await place();
  await stroke(hands, [200, 150], [280, 330]);
  await expect.poll(async () => (await place()).y).toBeGreaterThan(usual.y + 80);
  await button(page, 'Undo').tap();
  await expect.poll(place).toBeNear(usual, 1);
});

test('and so are pages that have been put in another order', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third', 'Fourth']));
  const tiles = page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
  await expect(tiles).toHaveCount(4);
  /** The pages of the file, in the order in which they stand. */
  const order = () => tiles.evaluateAll((all) => all.map((tile) => /p\. (\d+)$/.exec(tile.ariaLabel!)![1]).join(''));
  const [from, to] = [(await tiles.nth(0).boundingBox())!, (await tiles.nth(1).boundingBox())!];
  const hands = await site.hands(tiles.nth(0));
  await stroke(hands, [40, 40], [to.x - from.x + to.width - 10, 60], () => page.locator('[data-dragged]').waitFor());
  await expect.poll(order).toBe('2134');
  await button(page, 'Undo').tap();
  await expect.poll(order).toBe('1234');
});
