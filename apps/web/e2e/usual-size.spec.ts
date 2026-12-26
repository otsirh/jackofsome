import { expect, pdf, test, type Locator, type Page, type Site } from '@jackofsome/e2e';
import { AT_WORK, button, staying, storage } from './atWork.ts';

// Whoever cannot read small letters tells the browser once how large they usually are to be, and expects every site to go by it.

test.skip(({ browserName }) => browserName !== 'firefox', 'Chromium reads this from a profile, and only the whole one does. Safari has no such setting');
// Twice as large as it comes with. Firefox has a size for each kind of letters, and goes by the language of the page.
const USUAL = 32;
const KINDS = ['x-western', 'el', 'ar'];
test.use({ launchOptions: { firefoxUserPrefs: Object.fromEntries(KINDS.map((kind) => [`font.size.variable.${kind}`, USUAL])) } });

const PAGES: typeof AT_WORK = {
  ...AT_WORK,
  async ''(page: Page, site: Site) {
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await expect(page.getByRole('alert')).toContainText('What should we do with');
  },
  async diff(page: Page) {
    for (const [index, text] of ['The rent is 800 euros.', 'The rent is 850 euros.'].entries()) await page.getByRole('textbox').nth(index).fill(text);
    await expect(page.getByRole('table')).toBeVisible();
  },
};

/** The smallest letters of the site have three quarters of the usual size. What is on a page of a document or on a picture is as large as in the file. */
const smaller = (page: Page) => page.evaluate((least) => [...document.querySelectorAll('body *')]
  .filter((element) => !element.closest('.paper') && element.checkVisibility() && [...element.childNodes].some((node) => node instanceof Text && node.data.trim()))
  .map((element) => ({ text: element.textContent.slice(0, 40), size: parseFloat(getComputedStyle(element).fontSize) }))
  .filter(({ size }) => size < least).map(({ text, size }) => `“${text}” has ${size} pixels`), 0.75 * USUAL);

for (const [name, work] of Object.entries(PAGES)) {
  test(`with letters twice as large, all of ${name || 'the home page'} is as large, and fits`, async ({ page, site }) => {
    test.slow();
    await site.open(`/${name}`, { storage });
    await work(page, site);
    // A large window, a lower one, and one as narrow as a phone.
    for (const [width, height] of [[1280, 1024], [1280, 720], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      expect.soft(await smaller(page), `Too small at ${width} by ${height}`).toEqual([]);
      await site.expectToFit(`${name || 'the home page'} at ${width} by ${height}`);
      // As much of it is left to the work as in a window half as high.
      if (height === 720) expect.soft(await staying(page), 'What stays at the top').toBeLessThanOrEqual(120);
    }
  });
}

test('buttons, fields and icons grow with the letters', async ({ page, site }) => {
  const sizeOf = async (thing: Locator) => {
    const { width, height } = (await thing.boundingBox())!;
    return [width, height].map(Math.round);
  };
  await site.open('/pdf-redact');
  await AT_WORK['pdf-redact']!(page, site);
  expect(await sizeOf(button(page, 'Undo'))).toEqual([80, 80]);
  expect(await sizeOf(button(page, 'Undo').locator('svg'))).toEqual([40, 40]);

  await site.open('/pdf-compress');
  await AT_WORK['pdf-compress']!(page, site);
  expect((await sizeOf(page.getByRole('textbox', { name: 'File up to' })))[1]).toBe(80);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('what stands in place of the site is as large as the person wants it', async ({ page }) => {
    await page.goto('/pdf-sign');
    await expect(page.locator('noscript p')).toHaveCSS('font-size', `${USUAL}px`);
  });
});
