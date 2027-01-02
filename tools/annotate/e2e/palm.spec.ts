import { expect, PALMS, png, test, type Page, type Palm, type Place, type Site } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const RED = '#e0261b';
const BLUE = '#1f62e0';
const WIDTH = 600;
/** Where the palm lies. */
const PALM: Place = [220, 260];
const WAVE = Array.from({ length: 25 }, (_, step): Place => [60 + step * 12, 120 + Math.sin(step / 2) * 30]);

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Everything that is drawn on the picture. */
const shapes = (page: Page) => page.getByRole('application');

/** Draws a box with the mouse, which leaves it selected, and says where it is on the screen. */
async function drawBox(page: Page, site: Site) {
  await button(page, 'Box').click();
  await site.drag(canvas(page), [100, 100], [300, 200], WIDTH);
  const box = page.getByRole('application', { name: 'Box', exact: true });
  await expect(button(page, 'Top left corner')).toBeVisible();
  return { box, place: (await box.boundingBox())! };
}

test('a pen and a mouse draw the same line, whatever else lies on the screen', async ({ page, site, looks }) => {
  await site.open('/annotate');
  const draw = async (tool: 'pen' | 'mouse', palm?: Palm) => {
    await site.drop(png('white.png', WIDTH, 400));
    await button(page, 'Pen').click();
    const hands = await site.hands(canvas(page), WIDTH);
    await hands.write(tool, WAVE, palm?.(hands, PALM));
    const saved = await site.download(button(page, 'Download'));
    await button(page, 'Another image').click();
    return looks.picture(saved);
  };
  const alone = await draw('pen');
  expect(alone.find(RED)).toBeNear({ x: 60, y: 90, width: 288, height: 60 }, 4);
  for (const [name, palm] of Object.entries(PALMS)) expect(await draw('pen', palm), `The palm ${name}`).toLookLike(alone, { within: 0 });
  // On a laptop with such a screen.
  expect(await draw('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toLookLike(alone, { within: 0 });
});

test('the palm takes nothing out of the hand that holds the pen', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(png('white.png', WIDTH, 400));
  const { box, place } = await drawBox(page, site);

  // The toolbar is above the picture, so the palm lies on the picture while the pen chooses something there.
  const hands = await site.hands(canvas(page), WIDTH);
  await hands.fingers([400, 300]);
  await hands.fingers([430, 330]);
  await (await site.hands(button(page, 'Blue'))).write('pen', [[10, 10]]);
  await hands.fingers();
  await expect.poll(async () => (await looks.screen(canvas(page))).find(RED)).toBeNull();
  await expect(shapes(page)).toHaveCount(1);

  // It is still the box that is selected. Otherwise the pen would draw a new one in it.
  await hands.fingers([400, 300]);
  await hands.write('pen', [[200, 150], [220, 160], [240, 170]]);
  await hands.fingers();
  const { width: wide } = (await canvas(page).boundingBox())!;
  await expect.poll(() => box.boundingBox()).toBeNear({ ...place, x: place.x + (40 * wide) / WIDTH, y: place.y + (20 * wide) / WIDTH });
  await expect(shapes(page)).toHaveCount(1);
  expect((await looks.screen(canvas(page))).find(BLUE)).not.toBeNull();
});

test('two fingers make the picture larger, and leave nothing of what the first one has begun', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('white.png', WIDTH, 400));
  const { box, place } = await drawBox(page, site);
  const browser = await page.context().newCDPSession(page);
  const hands = await site.hands(canvas(page), WIDTH);
  const zoom = () => page.evaluate(() => visualViewport!.scale);
  /** The first finger goes this far before the second one comes down beside it, and then they move apart. After that all is seen again as before. */
  const pinch = async ([x, y]: Place, alone: number, late = 0) => {
    for (let way = 0; way <= alone; way += 5) await hands.fingers([x - way, y]);
    await page.waitForTimeout(late);
    for (let way = 0; way <= 60; way += 5) await hands.fingers([x - alone - way, y], [x + 200 + way, y]);
    await hands.fingers();
    await expect.poll(zoom).toBeGreaterThan(1.2);
    await browser.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await expect.poll(zoom).toBe(1);
  };

  // The box is where it was, and still selected.
  await pinch([150, 150], 5);
  expect(await box.boundingBox()).toBeNear(place, 0.1);
  await expect(button(page, 'Top left corner')).toBeVisible();
  // Chromium does not tell the page that it has begun to zoom if the first finger has drawn something by then.
  await button(page, 'Pen').click();
  await pinch([300, 300], 40);
  await expect(shapes(page)).toHaveCount(1);
  // So late that it could be the palm, and only the page getting larger says that it is not.
  await pinch([300, 300], 40, 500);
  await expect(shapes(page)).toHaveCount(1);
  // A tap with two fingers is not one that puts a number there.
  await button(page, 'Number').click();
  await hands.fingers([300, 300]);
  await hands.fingers([300, 300], [400, 300]);
  await hands.fingers();
  await expect(shapes(page)).toHaveCount(1);

  // There is nothing to take back but the box.
  await button(page, 'Undo').click();
  await expect(shapes(page)).toHaveCount(0);
  await expect(button(page, 'Undo')).toBeDisabled();
});
