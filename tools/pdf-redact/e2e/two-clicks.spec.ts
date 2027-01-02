import { expect, pdf, rawPdf, rawPages, test, type Page, type Place, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
const NAME = 'Maria Petrova';

const paper = (page: Page, number = 1) => page.locator('.paper').nth(number - 1);
const box = (page: Page) => page.locator('[data-box]');
const draft = (page: Page) => page.locator('[class*="draft"]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What is to be done next, and that somebody hears it who does not see it. */
const next = (page: Page) => page.getByRole('status').filter({ hasText: /^Now (click|tap) the opposite corner\./ });

/** Nothing is left of a corner: no box, no beginning of one, nothing to undo, and nothing that is said. */
async function expectNothing(page: Page, boxes = 0) {
  await expect(next(page)).toHaveCount(0);
  await expect(draft(page)).toHaveCount(0);
  await expect(box(page)).toHaveCount(boxes);
  if (boxes === 0) await expect(button(page, 'Undo')).toBeDisabled();
}

/** Where a box lies on its page, in points. */
async function placeOf(page: Page, number = 1) {
  const [inner, outer] = [(await box(page).last().boundingBox())!, (await paper(page, number).boundingBox())!];
  const scale = outer.width / WIDTH;
  return { x: (inner.x - outer.x) / scale, y: (inner.y - outer.y) / scale, width: inner.width / scale, height: inner.height / scale };
}

test('two clicks cover what a drag from the one to the other covers', async ({ page, site, looks, isMobile }) => {
  const contract = rawPdf('contract.pdf', rawPages([`Tenant: ${NAME}`, 'Rent: 500']));
  const [from, to]: Place[] = [[50, 70], [320, 110]];
  const cover = {
    async withClicks() {
      await site.pressAt(paper(page), from!, WIDTH);
      await expect(next(page)).toHaveText(isMobile ? 'Now tap the opposite corner.' : 'Now click the opposite corner. Esc cancels.');
      await expect(box(page)).toHaveCount(0);
      await site.pressAt(paper(page), to!, WIDTH);
    },
    withDrag: () => site.drag(paper(page), from!, to!, WIDTH),
  };
  const saved = [];
  for (const way of [cover.withClicks, cover.withDrag]) {
    await site.open('/pdf-redact');
    await site.drop(contract);
    await way();
    // It is chosen, the keyboard is on it, and it is a single step.
    await expect(box(page)).toBeFocused();
    await expectNothing(page, 1);
    await page.keyboard.press('Delete');
    await expect(box(page)).toHaveCount(0);
    for (const step of ['Undo', 'Undo']) await button(page, step).click();
    await expectNothing(page);
    await button(page, 'Redo').click();
    saved.push(await site.download(button(page, 'Download PDF')));
  }
  const [clicked, dragged] = [await looks.pdf(saved[0]!), await looks.pdf(saved[1]!)];
  expect(saved[0]!).not.toHold('Petrova');
  expect(clicked.part({ x: 53, y: 73, width: 264, height: 34 })).toLookLike('#000000', { within: 0 });
  // A finger comes down between two pixels, and a mouse does not.
  expect(clicked).toLookLike(dragged, { except: isMobile ? 1000 : 0 });
});

test('a corner that was set is given up in many ways, and nothing is left of it', async ({ page, site, isMobile }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:', 'Rent:']));
  const ways: Record<string, () => Promise<unknown>> = {
    Escape: () => page.keyboard.press('Escape'),
    'the keys of Undo': () => page.keyboard.press('ControlOrMeta+z'),
    'the button of Undo': () => button(page, 'Undo').click(),
    // What is on the screen is what gets printed.
    printing: () => page.evaluate(() => dispatchEvent(new Event('beforeprint'))),
    'a second press in the same place': () => site.pressAt(paper(page), [202, 202], WIDTH),
  };
  for (const [name, giveUp] of Object.entries(ways)) {
    await test.step(name, async () => {
      await site.pressAt(paper(page), [200, 200], WIDTH);
      await expect(next(page)).toBeVisible();
      await expect(draft(page)).toHaveCount(1);
      await giveUp();
      await expectNothing(page);
    });
  }

  const { x, y } = (await paper(page).boundingBox())!;
  for (const clickCount of isMobile ? [] : [2, 3]) {
    await page.mouse.click(x + 200, y + 200, { clickCount });
    await site.comeToRest();
    await expectNothing(page);
  }

  // What the button does, it does, and nothing else comes of the corner.
  await site.pressAt(paper(page), [100, 100], WIDTH);
  await button(page, 'Box').click();
  await expect(box(page)).toBeFocused();
  await expectNothing(page, 1);
  await page.keyboard.press('Delete');
  // And so does a drag.
  await site.pressAt(paper(page), [100, 100], WIDTH);
  await expect(next(page)).toBeVisible();
  await site.drag(paper(page), [200, 200], [300, 260], WIDTH);
  await expectNothing(page, 1);
  expect(await placeOf(page)).toBeNear({ x: 200, y: 200, width: 100, height: 60 }, 2);
});

test('the box can be higher than the window, and zooming and scrolling do not give it up', async ({ page, site, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 900, height: 500 });
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await site.pressAt(paper(page), [100, 40], WIDTH);
  await expect(draft(page)).toHaveCount(1);
  for (const name of ['Zoom in', 'Zoom in']) await button(page, name).click();
  await paper(page).evaluate((element) => scrollBy(0, element.getBoundingClientRect().bottom - innerHeight + 20));
  // The hint is out of sight now. What is to be done is said where the person is.
  await expect(next(page)).not.toBeInViewport();
  await expect(page.locator('.notice-afloat')).toBeInViewport();
  const { bottom, width } = await paper(page).evaluate((element) => element.getBoundingClientRect().toJSON());
  const at: Place = [300 * (width / WIDTH), (await paper(page).boundingBox())!.height - (bottom - 300)];
  if (!isMobile) {
    const { x, y } = (await paper(page).boundingBox())!;
    await page.mouse.move(x + at[0], y + at[1]);
    await expect(async () => expect((await draft(page).boundingBox())!.height).toBeGreaterThan(500)).toPass();
  }
  await site.pressAt(paper(page), at);
  await expectNothing(page, 1);
  await expect(page.locator('.notice-afloat')).toHaveCount(0);
  const { height, ...rest } = await placeOf(page);
  expect(rest).toBeNear({ x: 100, y: 40, width: 200 }, 2);
  expect(height).toBeGreaterThan(500);
});

test('a click that lets go of a box begins no other one, and a click on another page begins anew there', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:', 'Rent:']));
  await site.drag(paper(page), [100, 100], [200, 150], WIDTH);
  await expect(box(page)).toBeFocused();
  // Once that is taken back, there is nothing to let go of.
  await button(page, 'Undo').click();
  await expect(box(page)).toHaveCount(0);
  await site.pressAt(paper(page), [300, 300], WIDTH);
  await expect(next(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Redo').click();
  await expect(page.locator('[data-selected]')).toHaveCount(1);

  await site.pressAt(paper(page), [300, 300], WIDTH);
  await expect(page.locator('[data-selected]')).toHaveCount(0);
  await expectNothing(page, 1);

  await site.pressAt(paper(page), [400, 300], WIDTH);
  await expect(next(page)).toBeVisible();
  await site.pressAt(paper(page, 2), [100, 100], WIDTH);
  await expect(next(page)).toBeVisible();
  await expect(paper(page).locator(draft(page))).toHaveCount(0);
  await expect(paper(page, 2).locator(draft(page))).toHaveCount(1);
  await site.pressAt(paper(page, 2), [250, 180], WIDTH);
  await expectNothing(page, 2);
  expect(await placeOf(page, 2)).toBeNear({ x: 100, y: 100, width: 150, height: 80 }, 2);
});

test('the second click counts on a box that is there already, and beside the page as far as its edge', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  await site.drag(paper(page), [100, 100], [300, 200], WIDTH);
  await site.pressAt(paper(page), [400, 300], WIDTH);
  await site.pressAt(paper(page), [500, 60], WIDTH);
  await site.pressAt(box(page).first(), [60, 30]);
  await expectNothing(page, 2);
  await expect(box(page).last()).toBeFocused();
  const second = await placeOf(page);
  expect(second.x + second.width).toBeCloseTo(500, -1);
  expect(second.x).toBeGreaterThan(110);

  await site.pressAt(paper(page), [400, 300], WIDTH);
  await site.pressAt(paper(page), [500, 400], WIDTH);
  await expect(next(page)).toBeVisible();
  const { width, height } = (await paper(page).boundingBox())!;
  const viewer = page.locator('[class*="viewer"]');
  const [inner, outer] = [(await paper(page).boundingBox())!, (await viewer.boundingBox())!];
  await site.pressAt(viewer, [inner.x - outer.x + width + 8, inner.y - outer.y + (420 * width) / WIDTH]);
  await expectNothing(page, 3);
  expect(await placeOf(page)).toBeNear({ x: 500, y: 400, width: 95, height: 20 }, 2);
  expect(height).toBeGreaterThan(width);
});

test('what is to be done next is read out, and moves nothing on a narrow screen', async ({ page, site }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const places = () => page.evaluate(() => ['.toolbar', '.hint', '.paper'].map((part) => document.querySelector(part)!.getBoundingClientRect().toJSON()));
  const said = page.locator('.hint-next[role="status"]');
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    await paper(page).scrollIntoViewIfNeeded();
    const before = await places();
    await site.pressAt(paper(page), [200, 60], WIDTH);
    await expect(said).not.toBeEmpty();
    expect(await places(), lang).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(said).toHaveCount(0);
    expect(await places(), lang).toEqual(before);
  }
  await site.chooseLanguage('en');
  await site.pressAt(paper(page), [200, 60], WIDTH);
  await expect(next(page)).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  await site.expectAccessible();
  await expect(next(page)).toBeVisible();
});

test.describe('with fingers', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have several fingers on the screen');
  test.use({ hasTouch: true });

  const tap = async (site: Site, page: Page, place: Place) => {
    const hands = await site.hands(paper(page), WIDTH);
    await hands.fingers(place);
    await hands.fingers();
  };

  test('two fingers give the corner up, and one that scrolls does not', async ({ page, site }) => {
    await site.open('/pdf-redact');
    await site.drop(await pdf('contract.pdf', ['Tenant:', 'Rent:']));
    await tap(site, page, [100, 100]);
    await expect(next(page)).toHaveText('Now tap the opposite corner.');
    await site.dragFinger(paper(page), [300, 400], [300, 300], { width: WIDTH });
    await site.comeToRest();
    await expect(next(page)).toBeVisible();
    await expect(box(page)).toHaveCount(0);
    const hands = await site.hands(paper(page), WIDTH);
    await hands.fingers([200, 400]);
    await hands.fingers([200, 400], [300, 420]);
    await hands.fingers([150, 400], [350, 420]);
    await hands.fingers();
    await expectNothing(page);
  });
});
