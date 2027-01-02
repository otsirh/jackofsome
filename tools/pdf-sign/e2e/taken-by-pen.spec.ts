import { expect, PALMS, pdf, test, type Locator, type Page, type Palm, type Place, type Site } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const WIDTH = 595;

const layer = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Writes an address that is large enough for a hand to lie on it. It begins at 100, 200, and is about 170 wide and 85 high. */
async function writeAddress(page: Page, site: Site): Promise<Locator> {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await site.clickAt(layer(page), [100, 200], WIDTH);
  await page.keyboard.type(['Maria Petrova', 'Jack of Some Limited', '12 Alexander Nevsky Square', 'Third floor, second door', '1000 Sofia', 'Bulgaria'].join('\n'));
  await page.keyboard.press('Escape');
  return page.getByRole('application', { name: 'Maria Petrova' });
}

/** Where it lies on its page, in points. */
async function placeOf(inner: Locator, outer: Locator) {
  const [item, page] = [(await inner.boundingBox())!, (await outer.boundingBox())!];
  const scale = page.width / WIDTH;
  return { x: (item.x - page.x) / scale, y: (item.y - page.y) / scale };
}

/** So short that a browser takes it for a click. */
const tap: Palm = (hands, at) => async (step) => {
  if (step === 6) await hands.fingers(at);
  if (step === 10) await hands.fingers();
};

test('a pen and a mouse take a text elsewhere, whatever else lies on the screen', async ({ page, site }) => {
  const text = await writeAddress(page, site);
  // Now every press on the page leaves a mark there.
  await button(page, 'Check').click();
  const { x, y } = await placeOf(text, layer(page));
  const hands = await site.hands(layer(page), WIDTH);
  const way = Array.from({ length: 21 }, (_, step): Place => [x + 15 + step * 5, y + 15 + step * 4]);
  const onText: Place = [x + 130, y + 60];
  const take = async (tool: 'pen' | 'mouse', palm?: Palm, at = onText) => {
    await hands.write(tool, way, palm?.(hands, at));
    const after = await placeOf(text, layer(page));
    await expect(page.getByRole('application')).toHaveCount(1);
    await button(page, 'Undo').click();
    await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x, y });
    return after;
  };
  const alone = await take('pen');
  expect(alone).toBeNear({ x: x + 100, y: y + 80 }, 1);
  for (const [name, palm] of Object.entries(PALMS)) expect(await take('pen', palm), `The palm ${name}`).toBeNear(alone);
  expect(await take('pen', tap, [450, 230]), 'The palm only touches the page').toBeNear(alone);
  // On a laptop with such a screen.
  expect(await take('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toBeNear(alone);
});

test('a quick drag takes a text to where it ends, although a busy phone tells only of its two ends', async ({ page, site }) => {
  const text = await writeAddress(page, site);
  const { x, y } = await placeOf(text, layer(page));
  await (await site.hands(layer(page), WIDTH)).flick([x + 15, y + 15], [x + 115, y + 95]);
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x: x + 100, y: y + 80 }, 1);
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveCount(0);
});

test('what the system takes back, and what Escape gives up, leaves everything as it was', async ({ page, site }) => {
  const text = await writeAddress(page, site);
  const { x, y } = await placeOf(text, layer(page));
  // There is something to redo as well.
  await site.drag(layer(page), [x + 15, y + 15], [x + 15, y + 115], WIDTH);
  await button(page, 'Undo').click();
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x, y });

  const hands = await site.hands(layer(page), WIDTH);
  await hands.fingers([x + 60, y + 30]);
  await hands.fingers([x + 120, y + 60]);
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x: x + 60, y: y + 30 }, 1);
  await hands.takeFingersBack();
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x, y });

  await hands.write('mouse', Array.from({ length: 10 }, (_, step): Place => [x + 15 + step * 5, y + 15]), async (step) => {
    if (step === 7) await page.keyboard.press('Escape');
  });
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x, y });
  await button(page, 'Redo').click();
  await expect.poll(() => placeOf(text, layer(page))).toBeNear({ x, y: y + 100 }, 1);
});
