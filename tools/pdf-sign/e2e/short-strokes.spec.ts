import { expect, pdf, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const BLUE = '#1c3296';
/** A line of 30 pixels, as thick as the pen. */
const BAR = { x: 58.7, y: 78.7, width: 32.6, height: 2.6 };

async function openPad(page: Page, site: Site): Promise<Locator> {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  return page.getByRole('dialog').locator('canvas');
}

test('the bar of a t is a line, although a quick hand and a busy phone tell only of its two ends', async ({ page, site, looks }) => {
  const pad = await openPad(page, site);
  const { x, y } = (await pad.boundingBox())!;
  await page.mouse.move(x + 60, y + 80);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 80);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
  expect((await looks.screen(pad)).find(BLUE, 60)).toBeNear(BAR, 1);
});

test('nor does it matter if the pen has let go before the page hears of a move', async ({ page, site, looks, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test press a pen and let it go somewhere else without a move');
  const pad = await openPad(page, site);
  await (await site.hands(pad)).flick([60, 80], [90, 80]);
  await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
  expect((await looks.screen(pad)).find(BLUE, 60)).toBeNear(BAR, 1);
});
