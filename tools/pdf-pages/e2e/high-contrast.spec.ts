import { expect, pdf, test } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

test('what is dragged, and where it would land, can be seen in high contrast', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third']));
  const [first, third] = [page.getByRole('button', { name: /^Page 1\. / }), page.getByRole('button', { name: /^Page 3\. / })];
  await third.hover();
  await page.mouse.down();
  const { x, y, height } = (await first.boundingBox())!;
  await page.mouse.move(x + 10, y + height / 2, { steps: 8 });
  const [line, around] = await page.locator('[data-drop]').evaluate((tile) => (
    [getComputedStyle(tile, '::before'), getComputedStyle(document.body)].map(({ backgroundColor }) => backgroundColor)
  ));
  expect(line).not.toBe(around);
  // Without its shadow the label at the mouse would look like a part of the page that it is over.
  await expect(page.getByText('1 page', { exact: true })).not.toHaveCSS('outline-style', 'none');
  await page.mouse.up();
});
