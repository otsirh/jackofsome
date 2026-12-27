import { expect, png, test, type Page } from '@jackofsome/e2e';

/** Where the picture begins in the window, and whether anything of the page is beyond that. */
const measure = (page: Page) => page.locator('canvas').evaluate((canvas) => ({
  top: canvas.getBoundingClientRect().top, isLonger: document.documentElement.scrollHeight > document.documentElement.clientHeight,
}));

test('a picture that is all in the window stays where it is, however long the text above it is', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await site.open('/annotate');
  await site.drop(png('photo.png', 600, 400, '#ffffff'));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.locator('canvas'), [50, 50], [300, 200], 600);
  const { top } = await measure(page);
  for (const [tool, hint, isLonger] of [
    ['Hide', 'cannot be recovered', true], ['Highlight', 'what you want to highlight', false], ['Hide', 'cannot be recovered', true], ['Box', 'around a part', false],
  ] as const) {
    await page.getByRole('button', { name: tool }).click();
    await expect(page.locator('.hint p'), tool).toContainText(hint);
    expect(await measure(page), tool).toEqual({ top: expect.closeTo(top, 0), isLonger });
  }
  await page.getByRole('button', { name: 'Hide' }).click();
  await expect.poll(async () => (await measure(page)).isLonger).toBe(true);
  // Nothing is left of it on paper, where it could be a sheet more, and on the next page.
  const beyond = () => page.evaluate(() => getComputedStyle(document.body).paddingBottom);
  await page.emulateMedia({ media: 'print' });
  expect(await beyond()).toBe('0px');
  await page.emulateMedia({ media: null });
  expect(await beyond()).not.toBe('0px');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.locator('.home')).toBeVisible();
  expect(await beyond()).toBe('0px');
});
