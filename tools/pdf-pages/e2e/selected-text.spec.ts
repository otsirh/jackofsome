import { expect, pdf, test, type Locator, type Page, type Place, type Site } from '@jackofsome/e2e';

/** Takes the first of three pages behind the last one, while everything around them is selected. */
async function takeToTheEnd(page: Page, site: Site, drag: (list: Locator, from: Place, to: Place) => Promise<void>): Promise<void> {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third']));
  const list = page.getByRole('list');
  const tiles = page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
  await expect(tiles).toHaveCount(3);
  await site.selectAll(list);

  const { x, y } = (await list.boundingBox())!;
  const [first, last] = [(await tiles.nth(0).boundingBox())!, (await tiles.nth(2).boundingBox())!];
  await drag(list, [first.x - x + first.width / 2, first.y - y + 60], [last.x - x + last.width - 10, last.y - y + 60]);
  await expect(tiles.nth(2)).toHaveAccessibleName('Page 3. contract.pdf, p. 1');
}

test('a page is taken to another place while everything around it is selected', async ({ page, site }) => {
  await takeToTheEnd(page, site, (...way) => site.drag(...way));
});

test('of the pages themselves nothing is selected, or a finger that rests beside one would select the names of all', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second']));
  await expect(page.getByText('contract.pdf, p. 2')).toBeVisible();
  await site.selectAll(page.getByRole('list'));
  expect(await site.selectedText()).not.toContain('contract.pdf');
});

test.describe('with a finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true });

  test('a page is taken to another place while everything around it is selected', async ({ page, site }) => {
    // Where a finger can drag what is selected, as on Android, the browser does so once it has rested a little longer.
    const rested = () => expect.poll(() => site.selectedText()).toBe('');
    await takeToTheEnd(page, site, (list, from, to) => site.dragFinger(list, from, to, { rested }));
  });
});
