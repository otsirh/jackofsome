import { expect, pdf, png, test, type Page, type Place, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
const HEIGHT = 842;
/** The signature is a box full of this colour, so it can be found in the file. */
const BLUE = '#1c3296';

const paper = (page: Page, number = 1) => page.locator('.paper').nth(number - 1);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What was added to the pages. While it is seen on another page, it is hidden on its own one. */
const item = (page: Page) => page.locator('[data-item]').filter({ visible: true });
/** What is to be done next, and that somebody hears it who does not see it. */
const next = (page: Page) => page.getByRole('status').filter({ hasText: /^Now (click|tap) where it should go\./ });

/** Where an item is on its page, in points. */
async function placeOf(page: Page, number = 1) {
  const [inner, outer] = [(await item(page).boundingBox())!, (await paper(page, number).boundingBox())!];
  const scale = outer.width / WIDTH;
  return { x: (inner.x - outer.x) / scale, y: (inner.y - outer.y) / scale, width: inner.width / scale, height: inner.height / scale };
}
async function middleOf(page: Page, number = 1) {
  const { x, y, width, height } = await placeOf(page, number);
  return { x: x + width / 2, y: y + height / 2 };
}
/** A place on a page, in the window. */
async function inWindow(page: Page, number: number, [x, y]: Place): Promise<Place> {
  const sheet = (await paper(page, number).boundingBox())!;
  return [sheet.x + (x * sheet.width) / WIDTH, sheet.y + (y * sheet.width) / WIDTH];
}

/** Presses "Move" in the small bar, on a phone with a finger, and not so soon after the last time that it would be a double click. */
async function lift(page: Page, isPhone: boolean): Promise<void> {
  await page.clock.runFor(600);
  await (isPhone ? button(page, 'Move').tap() : button(page, 'Move').click());
  await expect(next(page)).toHaveText(isPhone ? 'Now tap where it should go.' : 'Now click where it should go. Esc cancels.');
}

/** Opens one page with a mark on it, which is chosen. */
async function openMarked(page: Page, site: Site, place: Place): Promise<void> {
  await page.clock.install();
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc, font }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 100, y: HEIGHT - 200, width: 200, height: 20, font }),
  }]));
  await button(page, 'Check').click();
  await site.pressAt(paper(page), place, WIDTH);
  await expect(item(page)).toHaveCount(1);
}

test('"Move" and a click take a signature to where a drag takes it, also to another page', async ({ page, site, looks, isMobile }) => {
  const src = `data:image/png;base64,${Buffer.from(png('signature.png', 100, 40, BLUE).bytes).toString('base64')}`;
  const contract = await pdf('contract.pdf', ['Tenant:', 'Rent:']);
  const place: Place = [420, 70];
  const ways = {
    async withClicks() {
      await lift(page, isMobile);
      // The place can be looked for meanwhile.
      await page.evaluate(() => scrollTo(0, 0));
      await site.pressAt(paper(page, 2), place, WIDTH);
    },
    async withDrag() {
      const { x, y } = await middleOf(page);
      await page.mouse.move(...(await inWindow(page, 1, [x, y])));
      await page.mouse.down();
      // As in `site.drag`: a browser drags what is selected only after such a rest.
      await page.waitForTimeout(200);
      await page.mouse.move(...(await inWindow(page, 2, place)), { steps: 8 });
      await page.mouse.up();
    },
  };
  // A finger comes down between two pixels, and a mouse does not.
  const near = isMobile ? 2 : 1;
  const saved = [];
  await page.clock.install();
  for (const way of [ways.withClicks, ways.withDrag]) {
    await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': JSON.stringify({ src, width: 100, height: 40 }) } });
    await site.drop(contract);
    // A signature goes into the middle of the window. There it is still page 1, and page 2 begins below it.
    await paper(page, 2).evaluate((element) => {
      element.scrollIntoView();
      scrollBy(0, (-innerHeight * 2) / 3);
    });
    await button(page, 'Signature').click();
    await expect(paper(page).locator(item(page))).toHaveCount(1);
    const was = await middleOf(page);

    await way();
    await expect(next(page)).toHaveCount(0);
    await expect(paper(page, 2).locator(item(page))).toHaveCount(1);
    await expect(item(page)).toBeFocused();
    expect(await middleOf(page, 2)).toBeNear({ x: place[0], y: place[1] }, near);
    saved.push((await looks.pdf(await site.download(button(page, 'Download PDF')), { page: 2, scale: 2 })).find(BLUE)!);
    // It is a single step.
    await button(page, 'Undo').click();
    await expect(paper(page).locator(item(page))).toHaveCount(1);
    expect(await middleOf(page)).toBeNear(was, 0.5);
    await button(page, 'Undo').click();
    await expect(item(page)).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
  }
  expect(saved[0]!).toBeNear(saved[1]!, 2 * near);
});

test('nothing that lies at the place hears of the click, and at the edge of the page all of it stays in sight', async ({ page, site, isMobile }) => {
  await openMarked(page, site, [400, 300]);
  await button(page, 'Text').click();
  await lift(page, isMobile);
  await site.pressAt(paper(page), [200, 190], WIDTH);
  await expect(next(page)).toHaveCount(0);
  await site.comeToRest();
  expect(await middleOf(page)).toBeNear({ x: 200, y: 190 }, 2);
  await expect(item(page)).toBeFocused();
  await expect(page.locator('[data-draft]')).toHaveCount(0);

  await lift(page, isMobile);
  await site.pressAt(paper(page), [WIDTH - 2, HEIGHT - 2], WIDTH);
  await expect(next(page)).toHaveCount(0);
  const { x, y, width, height } = await placeOf(page);
  expect({ right: x + width, bottom: y + height }).toBeNear({ right: WIDTH, bottom: HEIGHT }, 1);
});

test('when that is given up it is where it was, and there is nothing more to undo', async ({ page, site, isMobile }) => {
  await openMarked(page, site, [300, 120]);
  const was = await middleOf(page);
  const ways: Record<string, () => Promise<unknown>> = {
    Escape: () => page.keyboard.press('Escape'),
    'the keys of Undo': () => page.keyboard.press('ControlOrMeta+z'),
    'the button of Undo': () => button(page, 'Undo').click(),
    // What is on the screen is what gets printed.
    printing: () => page.evaluate(() => dispatchEvent(new Event('beforeprint'))),
    'another tool': () => button(page, 'Cross').click(),
  };
  for (const [name, giveUp] of Object.entries(ways)) {
    await test.step(name, async () => {
      await lift(page, isMobile);
      if (!isMobile) {
        await page.mouse.move(...(await inWindow(page, 1, [100, 200])));
        await expect.poll(() => middleOf(page)).toBeNear({ x: 100, y: 200 }, 1);
      }
      await giveUp();
      await expect(next(page)).toHaveCount(0);
      expect(await middleOf(page)).toBeNear(was, 0.5);
    });
  }
  // What a button in the small bar does, it does.
  const { width } = await placeOf(page);
  await lift(page, isMobile);
  await button(page, 'Larger').focus();
  await page.keyboard.press('Enter');
  await expect(next(page)).toHaveCount(0);
  expect((await placeOf(page)).width).toBeGreaterThan(width);
  for (const count of [1, 0]) {
    await button(page, 'Undo').click();
    await expect(item(page)).toHaveCount(count);
  }
  await expect(button(page, 'Undo')).toBeDisabled();
});

test('a double click on "Move" is a single one', async ({ page, site, isMobile }) => {
  test.skip(isMobile, 'A test cannot tap twice as quickly as a person');
  await openMarked(page, site, [300, 120]);
  await button(page, 'Move').dblclick();
  await expect(next(page)).toBeVisible();
  await site.comeToRest();
  await expect(next(page)).toBeVisible();
  await site.pressAt(paper(page), [150, 220], WIDTH);
  expect(await middleOf(page)).toBeNear({ x: 150, y: 220 }, 1);
});

test('a tap on a small mark presses none of the buttons beside it, and one that just misses a button does', async ({ page, site, isMobile }) => {
  test.skip(!isMobile, 'Only the engine of Safari looks for what is near a finger');
  // The mark is 7 pixels large on a phone, and the buttons come up 8 pixels above it, here to both of its sides.
  await openMarked(page, site, [480, 300]);
  await button(page, 'Select').click();
  await site.pressAt(paper(page), [150, 500], WIDTH);
  await expect(button(page, 'Move')).toHaveCount(0);
  const { x, y, width, height } = (await item(page).boundingBox())!;
  // The first one chooses it, and the second one finds the buttons there already.
  for (const _ of [1, 2]) {
    await page.clock.runFor(600);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(button(page, 'Move')).toBeVisible();
    // What has to be done next would be said only after a moment.
    await page.clock.runFor(600);
    await expect(next(page)).toHaveCount(0);
    expect(await item(page).boundingBox()).toEqual({ x, y, width, height });
  }
  const move = (await button(page, 'Move').boundingBox())!;
  await page.touchscreen.tap(move.x + 30, move.y + move.height + 3);
  await expect(next(page)).toBeVisible();
});

test('the small bar has room on a narrow screen, and what is to be done next moves nothing there', async ({ page, site, isMobile }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openMarked(page, site, [580, 120]);
  // This one has the shortest hint.
  await button(page, 'Select').click();
  const bar = page.locator('[class*="itemTools"] button');
  await expect(bar).toHaveCount(4);
  for (const each of await bar.all()) {
    await expect(each).toBeInViewport({ ratio: 1 });
    expect(await each.evaluate((element) => Math.min(element.clientWidth, element.clientHeight))).toBeGreaterThanOrEqual(40);
  }
  const places = () => page.evaluate(() => ['.toolbar', '.paper'].map((part) => document.querySelector(part)!.getBoundingClientRect().toJSON()));
  const said = page.locator('.hint-next[role="status"]');
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    await bar.first().scrollIntoViewIfNeeded();
    const before = await places();
    await page.clock.runFor(600);
    await (isMobile ? bar.nth(2).tap() : bar.nth(2).click());
    await expect(said).not.toBeEmpty();
    expect(await places(), lang).toEqual(before);
    // Not with a key: whoever presses one is told about the keys.
    await site.pressAt(paper(page), [580, 120], WIDTH);
    await expect(said).toHaveCount(0);
    expect(await places(), lang).toEqual(before);
  }
  await site.chooseLanguage('en');
  await lift(page, isMobile);
  await page.evaluate(() => scrollTo(0, 0));
  await site.expectAccessible();
  await expect(next(page)).toBeVisible();
});

test.describe('with fingers', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have several fingers on the screen');
  test.use({ hasTouch: true });

  test('two fingers give it up, and one that scrolls does not', async ({ page, site }) => {
    await openMarked(page, site, [300, 120]);
    const was = await middleOf(page);
    await lift(page, true);
    await site.dragFinger(paper(page), [300, 300], [300, 220], { width: WIDTH });
    await site.comeToRest();
    await expect(next(page)).toBeVisible();
    const hands = await site.hands(paper(page), WIDTH);
    await hands.fingers([200, 300]);
    await hands.fingers([200, 300], [300, 320]);
    await hands.fingers([150, 300], [350, 320]);
    await hands.fingers();
    await expect(next(page)).toHaveCount(0);
    expect(await middleOf(page)).toBeNear(was, 0.5);
  });
});
