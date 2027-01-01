import { expect, pdf, png, test, type Page } from '@jackofsome/e2e';

// On a phone all tools stand below one another on the home page, and hardly any of them fits on the screen.
test.use({ viewport: { width: 390, height: 664 } });

const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
/** By how much the page goes on below all that is on it, as it does for a while to keep the work in its place. */
const beyond = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));

test('a tool begins at its top, however far down on the home page it was chosen, and the way back leads there again', async ({ page, site }) => {
  test.slow();
  await page.clock.install();
  await site.open('/');
  const cards = page.getByRole('main').getByRole('listitem').getByRole('link');
  // Only the press tells where the page was. If a card does not stand still yet, Playwright scrolls by itself before it presses, and
  // in Safari's engine none does for a moment after the page was scrolled by a part of a pixel.
  const pressed = await page.evaluateHandle(() => {
    const pressed = { at: 0 };
    addEventListener('pointerdown', () => (pressed.at = Math.round(scrollY)), true);
    return pressed;
  });
  for (const address of await cards.evaluateAll((links) => links.map((link) => link.getAttribute('href')!))) {
    // The first time the tool has to come. The second time all of it is there at once, and some of them are longer than the window.
    for (const visit of ['first', 'second']) {
      const card = page.locator(`main a[href="${address}"]`);
      await card.evaluate((link) => scrollBy({ top: link.getBoundingClientRect().top - 100, behavior: 'instant' }));
      await card.click();
      await expect(page.locator('.tool main')).toBeVisible();
      const chosenAt = await pressed.evaluate(({ at }) => at);
      expect(chosenAt, address).toBeGreaterThan(200);
      await expect.poll(() => scrolled(page), `${address}, ${visit} visit`).toBe(0);
      expect(await beyond(page)).toBe(0);
      await page.goBack();
      await expect(card).toBeVisible();
      await expect.poll(() => scrolled(page), `The way back from ${address}, ${visit} visit`).toBeCloseTo(chosenAt, -1);
      // Sooner than that, a press in the same place would be the second half of a double click.
      await page.clock.runFor(600);
    }
  }
});

for (const tool of ['pdf-sign', 'pdf-redact']) {
  test(`${tool}: a document that comes in the place of a longer one begins at its top`, async ({ page, site }) => {
    // Where there is less room, the way to another file is over the home page.
    await page.setViewportSize({ width: 1000, height: 664 });
    await site.open(`/${tool}`);
    await site.drop(await pdf('long.pdf', Array.from({ length: 12 }, (_, index) => `Page ${index + 1}`)));
    await page.getByRole('region', { name: 'Page 12' }).scrollIntoViewIfNeeded();
    expect(await scrolled(page)).toBeGreaterThan(2000);
    await page.getByRole('button', { name: 'Another file' }).click();
    await site.drop(await pdf('next.pdf', ['First', 'Second', 'Third']));
    await expect(page.getByRole('region')).toHaveCount(3);
    await expect(page.getByRole('region', { name: 'Page 1' })).toBeInViewport();
    expect([await scrolled(page), await beyond(page)]).toEqual([0, 0]);
  });
}

test('annotate: a small image in the place of a tall one is seen', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('tall.png', 300, 3000, '#c03030'));
  await expect(page.locator('canvas')).toBeVisible();
  await page.evaluate(() => scrollTo({ top: 99_999, behavior: 'instant' }));
  await site.drop(png('small.png', 300, 200, '#3050c0'), page.locator('main'));
  await expect(page.locator('canvas')).toBeInViewport({ ratio: 1 });
  expect(await beyond(page)).toBe(0);
});

test('pdf-pages: whoever is at the end of many pages and deletes most of them sees those that are left', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('long.pdf', Array.from({ length: 30 }, (_, index) => `Page ${index + 1}`)));
  const pages = page.getByRole('listitem');
  await expect(pages).toHaveCount(30);
  await page.getByRole('button', { name: 'Select all' }).click();
  await pages.first().getByRole('button', { name: /^Page 1\. / }).click();
  await page.evaluate(() => scrollTo({ top: 99_999, behavior: 'instant' }));
  expect(await scrolled(page)).toBeGreaterThan(1000);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(pages).toHaveCount(1);
  await expect(pages.first()).toBeInViewport();
  expect(await beyond(page)).toBe(0);
});
