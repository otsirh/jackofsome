import { setTimeout } from 'node:timers/promises';
import { expect, PALMS, pdf, test, type Locator, type Page, type Palm, type Place, type Site } from '@jackofsome/e2e';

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

test('a finger that has rested takes a page along, and one that scrolls does not, also when the page was busy meanwhile', async ({ page, site }) => {
  const { at, hands } = await openFour(page, site);
  const [[x, y], [toX]] = [at(0), at(3, 40)];
  for (const [rested, then] of [[60, '1234'], [600, '2341']] as const) {
    await hands.fingers([x, y]);
    // In the middle of a frame. When that is over, both its own clock and the finger are waiting for it.
    const busy = page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => {
      const end = performance.now() + 1200;
      while (performance.now() < end);
      done();
    })));
    // `page.waitForTimeout()` would wait for the page, which has to take a picture of itself for the trace.
    await setTimeout(rested);
    const moves: Promise<void>[] = [];
    for (let step = 1; step <= 10; step++) {
      moves.push(hands.fingers([x + ((toX - x) * step) / 10, y]));
      await setTimeout(16);
    }
    await Promise.all([busy, ...moves]);
    await hands.fingers();
    await expect.poll(() => order(page), `A finger that rested for ${rested} ms`).toBe(then);
  }
  // The first one has left nothing behind that could be undone.
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect.poll(() => order(page)).toBe('1234');
  await expect(undo).toBeDisabled();
});

test('a page of the file is taken only once the page has heard of all that the finger has done meanwhile, and each time anew', async ({ page, site }) => {
  await page.clock.install();
  const { at, hands } = await openFour(page, site);
  const taken = page.locator('[data-dragged]');
  await page.clock.pauseAt('2100-01-01');
  await hands.fingers(at(0));
  // The page has been busy, and comes to its own clock before anything else. The moves may come only after the next frame.
  await page.clock.fastForward(1000);
  await page.clock.runFor(16);
  await expect(taken).toHaveCount(0);
  await page.clock.runFor(16);
  await expect(taken).toHaveCount(1);
  await hands.fingers();

  // Two short touches, one after the other, are not a long one.
  await hands.fingers(at(1));
  await page.clock.runFor(200);
  await hands.fingers();
  await hands.fingers(at(1));
  await page.clock.runFor(200);
  await expect(taken).toHaveCount(0);
  await page.clock.runFor(200);
  await expect(taken).toHaveCount(1);
  await hands.fingers();
});

test('a finger that rests takes a page, although the one before it is still said to be there', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await pdf('contract.pdf', ['First', 'Second', 'Third']), await pdf('locked.pdf', ['Fourth', 'Fifth'], { password: 'secret' })]);
  const middle = async (thing: Locator): Promise<Place> => {
    const { x, y, width, height } = (await thing.boundingBox())!;
    return [x + width / 2, y + height / 2];
  };
  const hands = await site.hands(page.locator('body'));
  // Safari on an iPhone tells nothing of a finger on the cursor but that it is down, and takes the next one for the second. Here
  // the first one does stay. But the key in the field means that the hand has gone on.
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('secret');
  const lost = await middle(password);
  await hands.fingers(lost);
  await password.press('Enter');
  await expect(tiles(page)).toHaveCount(5);
  const [[x, y], [toX]] = [await middle(tiles(page).first()), await middle(tiles(page).nth(2))];
  await hands.fingers(lost, [x, y]);
  await expect(page.locator('[data-dragged]')).toHaveCount(1);
  for (let step = 1; step <= 10; step++) await hands.fingers(lost, [x + ((toX + 40 - x) * step) / 10, y]);
  await hands.fingers();
  await expect.poll(() => order(page)).toBe('23112');
});
