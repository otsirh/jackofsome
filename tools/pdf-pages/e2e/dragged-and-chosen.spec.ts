import { expect, pdf, test } from '@jackofsome/e2e';

test('a page is dragged without being chosen, and chosen by the next click, however soon it comes', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third', 'Fourth']));
  const tiles = page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
  await expect(tiles).toHaveCount(4);

  await tiles.nth(3).dragTo(tiles.nth(0), { targetPosition: { x: 20, y: 60 } });
  await expect(tiles.nth(0)).toHaveAccessibleName('Page 1. contract.pdf, p. 4');
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(0);
  // The browser has sent a click at the end of that. By hand, the next one comes a little later.
  await page.waitForTimeout(120);
  await tiles.nth(0).click();
  await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'true');
});
