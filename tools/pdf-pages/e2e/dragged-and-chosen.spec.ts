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

// Chrome and Safari forget a press if the thing that was pressed is gone by the time that the mouse is let go.
test('a page that is pressed is chosen, also if its small picture is drawn anew meanwhile', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second']));
  const tile = page.getByRole('button', { name: /^Page 2\. / });
  const picture = (await tile.locator('canvas').elementHandle())!;
  const { x, y } = (await tile.boundingBox())!;
  await page.mouse.move(x + 40, y + 40);
  await page.mouse.down();
  // All pages get a little less room, and each small picture is made for its own.
  await page.getByRole('list').filter({ has: tile }).evaluate((list) => { list.style.paddingInlineEnd = '4px'; });
  await expect.poll(() => picture.evaluate((canvas) => canvas.isConnected)).toBe(false);
  await page.mouse.up();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
});
