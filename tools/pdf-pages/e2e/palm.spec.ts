import { expect, PALMS, pdf, test, type Page, type Palm, type Place, type Site } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const tiles = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
/** The pages of the file, in the order in which they stand. */
const order = (page: Page) => tiles(page).evaluateAll((all) => all.map((tile) => /p\. (\d+)$/.exec(tile.ariaLabel!)![1]).join(''));

/** Opens four pages, all in one row. `at` is the middle of one of them, `right` is so far beside it. */
async function openFour(page: Page, site: Site) {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second', 'Third', 'Fourth']));
  await expect(tiles(page)).toHaveCount(4);
  const list = page.getByRole('list');
  const { x, y } = (await list.boundingBox())!;
  const places = await Promise.all([0, 1, 2, 3].map(async (index) => (await tiles(page).nth(index).boundingBox())!));
  const at = (index: number, right = 0): Place => [places[index]!.x - x + places[index]!.width / 2 + right, places[index]!.y - y + 60];
  return { at, hands: await site.hands(list) };
}

test('a pen and a mouse take a page to another place, whatever else lies on the screen', async ({ page, site }) => {
  const { at, hands } = await openFour(page, site);
  const [[x, y], [toX]] = [at(0), at(3, 40)];
  const way = Array.from({ length: 21 }, (_, step): Place => [x + ((toX - x) * step) / 20, y]);
  const take = async (tool: 'pen' | 'mouse', palm?: Palm) => {
    await hands.write(tool, way, palm?.(hands, at(1)));
    const after = await order(page);
    // The palm has chosen nothing either.
    await expect(page.getByRole('button', { pressed: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => order(page)).toBe('1234');
    return after;
  };
  expect(await take('pen')).toBe('2341');
  for (const [name, palm] of Object.entries(PALMS)) expect(await take('pen', palm), `The palm ${name}`).toBe('2341');
  // On a laptop with such a screen.
  expect(await take('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toBe('2341');
});

test('a quick drag goes to where it ends, although a busy phone tells only of its two ends', async ({ page, site }) => {
  const { at, hands } = await openFour(page, site);
  await hands.flick(at(0), at(2, 40));
  await expect.poll(() => order(page)).toBe('2314');
});
