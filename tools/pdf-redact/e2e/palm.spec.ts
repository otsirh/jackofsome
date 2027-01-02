import { expect, PALMS, pdf, test, type Locator, type Page, type Palm, type Place } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const WIDTH = 595;

const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
const box = (page: Page) => page.getByRole('application', { name: 'Box' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Straight from one place to another, with a step for everything that a palm does meanwhile. */
const way = ([x, y]: Place, [toX, toY]: Place) => Array.from({ length: 21 }, (_, step): Place => [x + ((toX - x) * step) / 20, y + ((toY - y) * step) / 20]);

/** Where the box lies on its page, in points. */
async function placeOf(inner: Locator, outer: Locator) {
  const [box, page] = [(await inner.boundingBox())!, (await outer.boundingBox())!];
  const scale = page.width / WIDTH;
  return { x: (box.x - page.x) / scale, y: (box.y - page.y) / scale, width: box.width / scale, height: box.height / scale };
}

test('a pen and a mouse draw, move and resize a box, whatever else lies on the screen', async ({ page, site }) => {
  // Fifteen drags, and for each of their steps the page is told on its own.
  test.slow();
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const hands = await site.hands(paper(page), WIDTH);
  const work = async (tool: 'pen' | 'mouse', palm?: Palm) => {
    await hands.write(tool, way([100, 100], [250, 170]), palm?.(hands, [450, 240]));
    // The palm lies on the box as well. A finger would have taken it along by the time that the mouse comes.
    await hands.write(tool, way([120, 120], [160, 150]), palm?.(hands, tool === 'pen' ? [220, 150] : [450, 240]));
    await hands.write(tool, way([290, 200], [350, 250]), palm?.(hands, [450, 240]));
    await expect(box(page)).toHaveCount(1);
    const place = await placeOf(box(page), paper(page));
    // Each of them is one step.
    for (let step = 0; step < 3; step++) await button(page, 'Undo').click();
    await expect(box(page)).toHaveCount(0);
    return place;
  };
  const alone = await work('pen');
  expect(alone).toBeNear({ x: 140, y: 130, width: 210, height: 120 }, 1);
  for (const [name, palm] of Object.entries(PALMS)) expect(await work('pen', palm), `The palm ${name}`).toBeNear(alone);
  // On a laptop with such a screen.
  expect(await work('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toBeNear(alone);
});

test('a quick drag goes to where it ends, although a busy phone tells only of its two ends', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const hands = await site.hands(paper(page), WIDTH);
  await hands.flick([100, 100], [250, 170]);
  await expect(box(page)).toHaveCount(1);
  await hands.flick([120, 120], [160, 150]);
  await hands.flick([290, 200], [350, 250]);
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear({ x: 140, y: 130, width: 210, height: 120 }, 1);
});

test('what the system takes back, and what Escape gives up, leaves everything as it was', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await site.drag(paper(page), [100, 100], [300, 200], WIDTH);
  const before = await placeOf(box(page), paper(page));
  // There is something to redo as well.
  await site.drag(paper(page), [200, 150], [200, 250], WIDTH);
  await button(page, 'Undo').click();
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear(before);

  const hands = await site.hands(paper(page), WIDTH);
  await hands.fingers([200, 150]);
  await hands.fingers([260, 180]);
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear({ ...before, x: 160, y: 130 }, 1);
  await hands.takeFingersBack();
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear(before);

  await hands.write('mouse', way([200, 150], [260, 180]), async (step) => {
    if (step === 15) await page.keyboard.press('Escape');
  });
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear(before);
  await button(page, 'Redo').click();
  await expect.poll(() => placeOf(box(page), paper(page))).toBeNear({ ...before, y: 200 }, 1);
});

test('two fingers make the page larger, leave no box, and take none along', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const browser = await page.context().newCDPSession(page);
  const hands = await site.hands(paper(page), WIDTH);
  const zoom = () => page.evaluate(() => visualViewport!.scale);
  const pinch = async ([x, y]: Place) => {
    await hands.fingers([x, y]);
    for (let way = 0; way <= 60; way += 5) await hands.fingers([x - way, y], [x + 100 + way, y]);
    await hands.fingers();
    await expect.poll(zoom).toBeGreaterThan(1.2);
    await browser.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await expect.poll(zoom).toBe(1);
  };
  await pinch([250, 200]);
  await expect(box(page)).toHaveCount(0);

  // The first finger comes down on the box that is selected, and then on a corner of it.
  await site.drag(paper(page), [200, 150], [300, 250], WIDTH);
  const before = await placeOf(box(page), paper(page));
  for (const finger of [[250, 200], [300, 250]] satisfies Place[]) {
    await pinch(finger);
    expect(await placeOf(box(page), paper(page)), `With a finger at ${finger}`).toBeNear(before);
  }
  await button(page, 'Undo').click();
  await expect(box(page)).toHaveCount(0);
});
