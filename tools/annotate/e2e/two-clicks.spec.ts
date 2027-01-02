import { expect, PALMS, png, test, type Page, type Paint, type Place, type Site } from '@jackofsome/e2e';

/** As wide as this, every pixel of the picture is one of the screen, on a phone too. */
const WIDTH = 300;
const HEIGHT = 200;

const canvas = (page: Page) => page.locator('canvas');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** All that is drawn on the picture. */
const marks = (page: Page) => page.locator('[data-shape]');
/** Where the first corner is, as long as nothing else is to be seen. */
const corner = (page: Page) => page.locator('[class*="corner"]');
/** What is to be done next, and that somebody hears it who does not see it. */
const next = (page: Page) => page.getByRole('status').filter({ hasText: /^Now (click|tap) / });

async function open(page: Page, site: Site, paint: Paint = '#ffffff'): Promise<void> {
  await site.open('/annotate');
  await site.drop(png('plan.png', WIDTH, HEIGHT, paint));
  await expect(canvas(page)).toBeVisible();
}

/** Nothing is left of what a click has begun: nothing drawn, no mark, nothing to undo, and nothing that is said. */
async function expectNothing(page: Page, drawn = 0): Promise<void> {
  await expect(next(page)).toHaveCount(0);
  await expect(corner(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(drawn);
  if (drawn === 0) await expect(button(page, 'Undo')).toBeDisabled();
}

const DRAWN: [tool: string, from: Place, to: Place][] = [
  ['Arrow', [20, 20], [90, 60]],
  // From the lower right, as a drag can go.
  ['Box', [180, 70], [110, 20]],
  ['Circle', [200, 20], [280, 70]],
  ['Highlight', [20, 90], [120, 120]],
  ['Hide', [150, 90], [280, 130]],
];

test('two clicks draw what a drag from the one to the other draws, and crop the same', async ({ page, site, looks }) => {
  const clicks = async (from: Place, to: Place) => {
    await site.pressAt(canvas(page), from);
    await expect(next(page)).toBeVisible();
    await site.pressAt(canvas(page), to);
  };
  const drag = (from: Place, to: Place) => site.drag(canvas(page), from, to);
  const saved = [];
  for (const way of [clicks, drag]) {
    // With something black on it that is to be hidden.
    await open(page, site, (x, y) => (x > 200 && x < 230 && y > 100 && y < 120 ? '#000000' : '#ffffff'));
    for (const [index, [tool, from, to]] of DRAWN.entries()) {
      await button(page, tool).click();
      await way(from, to);
      await expectNothing(page, index + 1);
      // It is chosen, and a single step.
      await expect(button(page, 'Delete')).toBeEnabled();
      await button(page, 'Undo').click();
      await expect(marks(page)).toHaveCount(index);
      await button(page, 'Redo').click();
    }
    const whole = await looks.picture(await site.download(button(page, 'Download')));
    await button(page, 'Crop').click();
    await way([10, 10], [290, 140]);
    await expect(button(page, 'Bring back the whole image')).toBeVisible();
    await expect(next(page)).toHaveCount(0);
    saved.push([whole, await looks.picture(await site.download(button(page, 'Download')))] as const);
  }
  const [[clicked, clickedCrop], [dragged, draggedCrop]] = [saved[0]!, saved[1]!];
  expect([dragged.width, dragged.height, draggedCrop.width, draggedCrop.height]).toEqual([WIDTH, HEIGHT, 280, 130]);
  expect(clicked).toLookLike(dragged, { within: 0 });
  expect(clickedCrop).toLookLike(draggedCrop, { within: 0 });
  // And there is something to compare.
  expect(clicked.find('#e0261b', 40)).not.toBeNull();
  expect(clicked.find('#000000', 40)).toBeNull();
});

test('with Shift, the second click makes a square as a drag does', async ({ page, site, isMobile }) => {
  test.skip(isMobile, 'A phone has no such key');
  const places = [];
  for (const way of ['clicks', 'drag']) {
    await open(page, site);
    await button(page, 'Box').click();
    if (way === 'clicks') {
      await site.clickAt(canvas(page), [20, 20]);
      await page.keyboard.down('Shift');
      await site.clickAt(canvas(page), [120, 60]);
    } else {
      await page.keyboard.down('Shift');
      await site.drag(canvas(page), [20, 20], [120, 60]);
    }
    await page.keyboard.up('Shift');
    await expect(marks(page)).toHaveCount(1);
    places.push(await marks(page).boundingBox());
  }
  expect(places[0]).toBeNear(places[1]!, 0);
  expect(places[0]!.width).toBeCloseTo(places[0]!.height, 0);
});

test('what a click has begun is given up in many ways, and nothing is left of it', async ({ page, site, isMobile }) => {
  await open(page, site);
  const ways: Record<string, () => Promise<unknown>> = {
    Escape: () => page.keyboard.press('Escape'),
    'the keys of Undo': () => page.keyboard.press('ControlOrMeta+z'),
    'the button of Undo': () => button(page, 'Undo').click(),
    'another colour': () => button(page, 'Green').click(),
    'the same tool': () => button(page, 'Arrow').click(),
    printing: () => page.evaluate(() => dispatchEvent(new Event('beforeprint'))),
    'a second press in the same place': () => site.pressAt(canvas(page), [101, 102]),
  };
  for (const [name, giveUp] of Object.entries(ways)) {
    await test.step(name, async () => {
      await site.pressAt(canvas(page), [100, 100]);
      await expect(next(page)).toHaveText(isMobile ? 'Now tap what the arrow should point at.' : 'Now click what the arrow should point at. Esc cancels.');
      await expect(corner(page)).toHaveCount(1);
      await giveUp();
      await expectNothing(page);
    });
  }
  const { x, y } = (await canvas(page).boundingBox())!;
  for (const clickCount of isMobile ? [] : [2, 3]) {
    await page.mouse.click(x + 100, y + 100, { clickCount });
    await site.comeToRest();
    await expectNothing(page);
  }
  // A drag draws what it always did, from where it begins.
  await site.pressAt(canvas(page), [20, 20]);
  await expect(next(page)).toBeVisible();
  await site.drag(canvas(page), [150, 100], [250, 150]);
  await expectNothing(page, 1);
  expect((await marks(page).boundingBox())!.x - x).toBeGreaterThan(130);
});

test('a click that lets go of something draws nothing, and the pen still draws only by hand', async ({ page, site }) => {
  await open(page, site);
  await button(page, 'Box').click();
  await site.drag(canvas(page), [20, 20], [100, 80]);
  await expect(button(page, 'Delete')).toBeEnabled();
  await site.pressAt(canvas(page), [200, 150]);
  await expect(button(page, 'Delete')).toBeDisabled();
  await expectNothing(page, 1);
  await site.pressAt(canvas(page), [250, 100]);
  await expect(next(page)).toBeVisible();
  for (const tool of ['Pen', 'Select']) {
    await button(page, tool).click();
    await expectNothing(page, 1);
    await site.pressAt(canvas(page), [200, 150]);
    await expectNothing(page, 1);
  }
});

test('what is drawn goes along with the mouse, and beside the picture a click ends it as a drag does', async ({ page, site, isMobile }) => {
  test.skip(isMobile, 'Nothing hovers over a phone');
  await open(page, site);
  const places = [];
  const { x, y } = (await canvas(page).boundingBox())!;
  for (const way of ['clicks', 'drag']) {
    await button(page, 'Box').click();
    await page.mouse.move(x + 200, y + 50);
    await page.mouse.down();
    if (way === 'clicks') {
      await page.mouse.up();
      const before = await canvas(page).evaluate((element) => (element as HTMLCanvasElement).toDataURL());
      await page.mouse.move(x + 250, y + 120);
      await expect(corner(page)).toHaveCount(0);
      expect(await canvas(page).evaluate((element) => (element as HTMLCanvasElement).toDataURL())).not.toBe(before);
    }
    await page.mouse.move(x + WIDTH + 40, y + 150);
    if (way === 'clicks') await page.mouse.down();
    await page.mouse.up();
    await expectNothing(page, 1);
    places.push(await marks(page).boundingBox());
    await page.keyboard.press('Delete');
    await expect(marks(page)).toHaveCount(0);
  }
  expect(places[0]).toBeNear(places[1]!, 0);
});

test('what is to be done next is read out, and moves nothing on a narrow screen', async ({ page, site }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await open(page, site);
  const places = () => page.evaluate(() => ['.toolbar', 'canvas'].map((part) => document.querySelector(part)!.getBoundingClientRect().toJSON()));
  const said = page.locator('.hint-next[role="status"]');
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    for (const tool of ['arrow', 'box']) {
      await page.locator(`button[data-tool="${tool}"]`).click();
      // The hint of a tool comes only a moment after the press. And three quick clicks in one place would begin nothing.
      await page.clock.runFor(600);
      const before = await places();
      await site.pressAt(canvas(page), [80, 50]);
      await expect(said).not.toBeEmpty();
      expect.soft(await places(), `${lang}, ${tool}`).toEqual(before);
      // Not with a key: whoever presses one is told about the keys.
      await site.pressAt(canvas(page), [81, 51]);
      await expect(said).toHaveCount(0);
      expect.soft(await places(), `${lang}, ${tool}`).toEqual(before);
    }
  }
  await site.chooseLanguage('en');
  await page.clock.runFor(600);
  await site.pressAt(canvas(page), [80, 50]);
  await expect(next(page)).toBeVisible();
  await site.expectAccessible();
});

test.describe('with fingers and a pen', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have several of them on the screen');
  test.use({ hasTouch: true });

  test('two fingers give it up, and a palm beside the pen begins nothing', async ({ page, site }) => {
    await open(page, site);
    const hands = await site.hands(canvas(page), WIDTH);
    await hands.fingers([100, 100]);
    await hands.fingers();
    await expect(next(page)).toHaveText('Now tap what the arrow should point at.');
    await hands.fingers([100, 100]);
    await hands.fingers([100, 100], [200, 110]);
    await hands.fingers([80, 100], [220, 110]);
    await hands.fingers();
    await expectNothing(page);

    for (const [name, palm] of Object.entries(PALMS)) {
      await hands.write('pen', [[20, 20], [60, 40], [100, 60]], palm(hands, [200, 150]));
      await expect(marks(page), `The palm ${name}`).toHaveCount(1);
      await expect(next(page), `The palm ${name}`).toHaveCount(0);
      await page.keyboard.press('Delete');
      await expect(marks(page)).toHaveCount(0);
    }
  });
});
