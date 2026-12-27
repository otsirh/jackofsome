import { expect, pdf, rawPdf, test, type Box, type Locator, type Page, type Place } from '@jackofsome/e2e';
import type { CDPSession } from '@playwright/test';

// Two fingers make a page larger, and an iPhone does it by itself when somebody goes into a field with small letters.
test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have two fingers on the screen');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

const BLUE = '#1c3296';
/** The browser tells some places in whole pixels of the page, and on one made three times as large these are three on the glass. */
const PIXEL = 3.5;

/** One finger, or two of them, on the glass. Playwright's own clicks know nothing of a page that has been made larger. */
class Glass {
  constructor(private readonly page: Page, private readonly browser: CDPSession) {}

  /** Where something is on the glass, in the pixels of a page that has not been made larger. */
  box(thing: Locator): Promise<Box> {
    return thing.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const { offsetLeft, offsetTop, scale } = visualViewport!;
      return { x: (left - offsetLeft) * scale, y: (top - offsetTop) * scale, width: width * scale, height: height * scale };
    });
  }

  async tap(name: string, role: 'button' | 'tab' = 'button'): Promise<void> {
    await this.draw(this.page.getByRole(role, { name, exact: true }), [[0.5, 0.5]]);
  }

  /** The page, by a finger that rests before it is lifted. Otherwise it would glide on, and the next tap would only stop it. */
  async move(thing: Locator, places: Place[]): Promise<void> {
    await this.draw(thing, places, 200);
  }

  /** Through these places of something, which are shares of its width and its height. */
  async draw(thing: Locator, places: Place[], rest = 0): Promise<void> {
    const { x, y, width, height } = await this.box(thing);
    const { zoom } = await this.view();
    for (const [step, [across, down]] of places.entries()) {
      const [left, top] = [x + width * across, y + height * down];
      expect(left > 0 && left < 390 && top > 0 && top < 844, `A finger can get to ${left}, ${top}`).toBe(true);
      // Chromium wants them in the pixels of the page.
      await this.browser.send('Input.dispatchTouchEvent', { type: step === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x: left / zoom, y: top / zoom }] });
    }
    if (rest > 0) await this.page.waitForTimeout(rest);
    await this.browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  /** As if two fingers had made the page larger, with something in the middle. What real ones do is in `palm.spec.ts`. */
  async enlarge(thing: Locator, zoom: number): Promise<void> {
    await this.setZoom(zoom);
    await thing.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  }

  async setZoom(zoom: number): Promise<void> {
    await this.browser.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom });
    await expect.poll(async () => (await this.view()).zoom).toBeCloseTo(zoom);
  }

  view(): Promise<Box & { zoom: number }> {
    return this.page.evaluate(() => {
      const { pageLeft: x, pageTop: y, width, height, scale: zoom } = visualViewport!;
      return { x, y, width, height, zoom };
    });
  }
}

const onGlass = async (page: Page) => new Glass(page, await page.context().newCDPSession(page));

test('on an enlarged page the dialog for the signature is as large as ever, and can be used', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  // With nothing written on it, so that all the ink there is belongs to the signature.
  await site.drop(await pdf('empty.pdf', ['']));
  const glass = await onGlass(page);
  const dialog = page.getByRole('dialog');
  await glass.tap('Signature');
  const usual = await glass.box(dialog);
  await glass.tap('Photo', 'tab');
  const usualPhoto = await glass.box(dialog);
  await glass.tap('Cancel');

  await glass.enlarge(page.getByRole('button', { name: 'Signature', exact: true }), 1.6);
  const { zoom, ...before } = await glass.view();
  await glass.tap('Signature');
  expect(await glass.box(dialog)).toBeNear(usual, PIXEL);
  // Another height leaves it in the middle.
  await glass.tap('Photo', 'tab');
  expect(await glass.box(dialog)).toBeNear(usualPhoto, PIXEL);
  await glass.tap('Draw', 'tab');
  expect(await glass.view(), 'What is seen of the page behind it').toBeNear(before, 1);

  // The line is where the finger was, and as sharp as the screen.
  const pad = dialog.locator('canvas');
  const { width, height } = await glass.box(pad);
  await glass.draw(pad, [[0.2, 0.3], [0.4, 0.6], [0.6, 0.6], [0.8, 0.6]]);
  await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
  const drawn = await looks.drawnOn(pad);
  expect(drawn).toBeNear({ width: width * 2, height: height * 2 }, 3);
  expect(drawn.find(BLUE, 90)).toBeNear({ x: 0.2 * drawn.width, y: 0.3 * drawn.height, width: 0.6 * drawn.width, height: 0.3 * drawn.height }, 8);

  // It lands where the person looks.
  await glass.tap('Place signature');
  await expect(dialog).toBeHidden();
  const placed = await glass.box(page.locator('[data-item]'));
  expect(placed.x).toBeGreaterThan(0);
  expect(placed.x + placed.width).toBeLessThan(390);
  expect(placed.y).toBeGreaterThan(0);
  expect(placed.y + placed.height).toBeLessThan(844);
  expect(zoom).toBeCloseTo((await glass.view()).zoom);
});

test('it opens where the person is, and can still be read when the page gets smaller again', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Annots [4 0 R] >>',
    4: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (signature) /Rect [280 20 390 60] >>',
  }));
  const glass = await onGlass(page);
  const dialog = page.getByRole('dialog');
  await glass.tap('Sign here: signature');
  const usual = await glass.box(dialog);
  await glass.tap('Cancel');

  // In the far corner, where nothing of a dialog in the middle of the window would be seen.
  await glass.enlarge(page.getByRole('button', { name: 'Sign here: signature' }), 3);
  const { zoom, ...before } = await glass.view();
  await glass.tap('Sign here: signature');
  expect(await glass.box(dialog)).toBeNear(usual, PIXEL);
  expect(await glass.view(), 'What is seen of the page behind it').toBeNear(before, 1);
  // Larger is what the person wants, to see something in it.
  await glass.setZoom(zoom * 1.5);
  expect((await glass.box(dialog)).width / usual.width).toBeCloseTo(1.5, 1);
  // An iPhone goes back by itself when the name is typed.
  for (const smaller of [2, 1]) {
    await glass.setZoom(smaller);
    await expect.poll(async () => Math.round((await glass.box(dialog)).width)).toBe(Math.round(usual.width));
    expect(await glass.box(dialog)).toBeNear(usual, PIXEL);
  }
});

test('a message that floats over the page is seen on an enlarged one too, as large as ever, and can be used', async ({ page, site }) => {
  let letThrough = () => {};
  const free = new Promise<void>((resolve) => (letThrough = resolve));
  await page.route(/NotoSansArabic/, (route) => free.then(() => route.continue()));
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:', '', 'Landlord:']));
  const glass = await onGlass(page);
  const sheet = page.getByRole('region', { name: 'Page 3' });
  const message = page.locator('.notice-unseen');
  await glass.tap('Text');
  await sheet.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await glass.draw(sheet, [[0.5, 0.4]]);
  await page.keyboard.type('سلام');
  await page.keyboard.press('Escape');
  await glass.tap('Select');
  site.expectError(/No room for a file/);
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = () => {
      throw new Error('No room for a file');
    };
  });
  await glass.tap('Download PDF');
  // Whoever goes on is not led to the message at the top.
  await glass.draw(sheet, [[0.5, 0.7]]);
  letThrough();
  await expect(message).toContainText('The file could not be saved.');
  const usual = await glass.box(message);
  expect(usual.y + usual.height).toBeCloseTo(844 - 16, 0);

  await glass.enlarge(sheet, 2.5);
  await expect.poll(() => glass.box(message)).toBeNear(usual, PIXEL);
  // It goes along when the page is moved under the glass, and gets no smaller and no larger with the page.
  await glass.move(sheet, [[0.6, 0.6], [0.5, 0.5], [0.4, 0.4]]);
  await expect.poll(() => glass.box(message)).toBeNear(usual, PIXEL);
  await glass.setZoom(1.5);
  await expect.poll(() => glass.box(message)).toBeNear(usual, PIXEL);
  await glass.tap('Show');
  await expect(message).toHaveCount(0);
  // The message itself is as large as the page, and wider than what is seen. It is shown from the start of its lines.
  const said = page.getByRole('alert');
  await expect.poll(async () => {
    const { x, y } = await glass.box(said);
    return x > 0 && x < 40 && y > 0 && y < 844 / 2;
  }).toBe(true);
});

test('whoever looks at a part of an enlarged page still sees it when the phone is turned, and after "+"', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', Array.from({ length: 12 }, (_, index) => `Clause ${index + 1}`)));
  const glass = await onGlass(page);
  const sheet = page.getByRole('region', { name: 'Page 7', exact: true });
  /** The point of the sheet in the middle of what is seen below the toolbar, as shares of its width and its height. */
  const middle = () => sheet.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const view = visualViewport!;
    const end = view.offsetTop + view.height;
    const start = Math.max(view.offsetTop, Math.min(end, document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom));
    return { across: (view.offsetLeft + view.width / 2 - left) / width, down: ((start + end) / 2 - top) / height };
  });
  const width = () => sheet.evaluate((element) => element.getBoundingClientRect().width);
  await sheet.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await glass.enlarge(sheet, 2.5);
  await glass.move(sheet, [[0.5, 0.5], [0.45, 0.45], [0.4, 0.4]]);
  const before = await middle();
  expect(before.across).toBeGreaterThan(0.52);
  // A page hears of a movement in the next frame. Nobody turns a phone before that.
  await page.waitForTimeout(200);

  const changes: [string, () => Promise<void>][] = [
    ['on its side', () => page.setViewportSize({ width: 844, height: 390 })],
    ['upright again', () => page.setViewportSize({ width: 390, height: 844 })],
    ['after "+"', () => page.getByRole('button', { name: 'Zoom in', exact: true }).evaluate((button: HTMLElement) => button.click())],
  ];
  for (const [name, change] of changes) {
    const old = await width();
    await change();
    await expect.poll(width, name).not.toBe(old);
    await expect.poll(middle, name).toBeNear(before, 0.02);
    await page.waitForTimeout(200);
  }
});
