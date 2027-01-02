import { expect, png, test, type Page, type Place, type Site } from '@jackofsome/e2e';

// The screenshot of a phone, marked up on that phone. Under the toolbar there is room for about half of it.
test.use({ viewport: { width: 390, height: 700 }, hasTouch: true });

const TWO_FINGERS = 'Two fingers move the image.';

const picture = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Everything that is drawn on the picture. */
const marks = (page: Page) => page.getByRole('application');
const hint = (page: Page) => page.locator('.hint');
const scrolled = (page: Page) => page.evaluate(() => window.scrollY);
/** And waits a moment. A finger that comes down while the page still moves only stops it. */
async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((top) => window.scrollTo(0, top), top);
  await page.waitForTimeout(200);
}
/** Fingers go 250 pixels up here. The page goes along for most of that: a browser first waits whether they mean to scroll. */
const ALONG = 150;

async function open(page: Page, site: Site): Promise<void> {
  await site.open('/annotate');
  await site.drop(png('screenshot.png', 585, 1266, '#ffffff'));
  await expect(picture(page)).toBeVisible();
}

type Way = [from: Place, to: Place];

/**
 * One finger, or two of them, from one place of the window to another. The first can be `ahead`: then it comes down there, and
 * has gone to where its way begins when the second one comes down, 100 ms later. They rest before they are lifted, or the page
 * would glide on.
 *
 * It says of every step when it happens. On a busy computer, 100 ms would soon be 300.
 */
async function swipe(page: Page, first: Way, second?: Way, ahead?: Place): Promise<void> {
  const browser = await page.context().newCDPSession(page);
  let now = Date.now() / 1000;
  const tell = async (type: 'touchStart' | 'touchMove' | 'touchEnd', wait: number, ...places: Place[]) => {
    now += wait / 1000;
    await browser.send('Input.dispatchTouchEvent', { type, timestamp: now, touchPoints: places.map(([x, y], id) => ({ x, y, id })) });
  };
  const at = ([from, to]: Way, part: number): Place => [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];

  await tell('touchStart', 0, ahead ?? first[0]);
  if (ahead) for (let step = 1; step <= 5; step++) await tell('touchMove', 16, at([ahead, first[0]], step / 5));
  if (second) await tell('touchStart', 20, first[0], second[0]);
  for (let step = 1; step <= 10; step++) await tell('touchMove', 16, at(first, step / 10), ...(second ? [at(second, step / 10)] : []));
  await tell('touchEnd', 200);
  await browser.detach();
}

test.describe('fingers on the picture', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ isMobile: true });

  test('with a tool that needs only a tap, one finger scrolls the page', async ({ page, site }) => {
    await open(page, site);
    for (const tool of ['Text', 'Number', 'Select']) {
      await scrollTo(page, 0);
      await button(page, tool).tap();
      await swipe(page, [[195, 600], [195, 350]]);
      await expect.poll(() => scrolled(page), tool).toBeGreaterThan(ALONG);
      await expect(page.getByRole('textbox')).toBeHidden();
    }
    // Also beside a text that is being typed, which stays open.
    await scrollTo(page, 0);
    await button(page, 'Text').tap();
    await page.touchscreen.tap(195, 450);
    await expect(page.getByRole('textbox')).toBeFocused();
    await swipe(page, [[195, 650], [195, 400]]);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(ALONG);
    await expect(page.getByRole('textbox')).toBeFocused();
    await expect(marks(page)).toHaveCount(0);
  });

  test('what one finger takes hold of goes along with it, and the page stays where it is', async ({ page, site }) => {
    await open(page, site);
    await button(page, 'Number').tap();
    await page.touchscreen.tap(195, 450);
    const { x, y } = (await marks(page).boundingBox())!;
    await swipe(page, [[195, 450], [255, 600]]);
    expect(await marks(page).boundingBox()).toBeNear({ x: x + 60, y: y + 150 }, 1);
    await button(page, 'Select').tap();
    await swipe(page, [[255, 600], [195, 450]]);
    expect(await marks(page).boundingBox()).toBeNear({ x, y }, 1);
    expect(await scrolled(page)).toBe(0);
  });

  test('with a tool that draws, one finger draws at once, and two move the page and leave nothing', async ({ page, site }) => {
    await open(page, site);
    for (const ahead of [undefined, [130, 600] as Place]) {
      await scrollTo(page, 0);
      // They keep their distance, so nobody takes it for making the page larger.
      await swipe(page, [[130, 540], [130, 290]], [[250, 600], [250, 350]], ahead);
      await expect.poll(() => scrolled(page), ahead ? 'The first one is ahead' : 'Both at once').toBeGreaterThan(ALONG);
      expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
      await expect(marks(page)).toHaveCount(0);
      await expect(button(page, 'Undo')).toBeDisabled();
    }

    const before = await scrolled(page);
    await swipe(page, [[130, 540], [250, 340]]);
    await expect(marks(page)).toHaveCount(1);
    expect(await scrolled(page)).toBe(before);
  });
});

test('a tap does what the tool is for', async ({ page, site }) => {
  await open(page, site);
  await button(page, 'Number').tap();
  await page.touchscreen.tap(195, 450);
  await expect(marks(page)).toHaveAccessibleName('Number 1');
  await button(page, 'Text').tap();
  await page.touchscreen.tap(100, 600);
  await expect(page.getByRole('textbox')).toBeFocused();
  await page.keyboard.insertText('Here');
  await page.touchscreen.tap(300, 400);
  await expect(page.getByRole('textbox')).toBeHidden();
  await expect(marks(page)).toHaveCount(2);

  // Beside everything, it lets go of what is selected.
  await expect(button(page, 'Delete')).toBeEnabled();
  await button(page, 'Select').tap();
  await page.touchscreen.tap(300, 400);
  await expect(button(page, 'Delete')).toBeDisabled();
});

/** Lets something scroll a little further in every frame until a finger comes down, as it does after a quick one. */
const glide = (page: Page, what: 'page' | 'enlarged page' | 'text box') => page.evaluate((what) => new Promise<void>((resolve) => {
  let [frame, last, times] = [0, 0, 0];
  const go = (now: number) => {
    if (what === 'page') window.scrollBy(0, 1);
    // A script cannot move an enlarged page under the glass. This is all that is heard of it.
    else (what === 'text box' ? document.querySelector('main textarea')! : visualViewport!).dispatchEvent(new Event('scroll'));
    // On a busy computer a frame can be so late that nobody would call this gliding.
    times = now - last < 250 ? times + 1 : 0;
    last = now;
    if (times === 10) resolve();
    frame = requestAnimationFrame(go);
  };
  frame = requestAnimationFrame(go);
  window.addEventListener('pointerdown', () => cancelAnimationFrame(frame), { capture: true, once: true });
}), what);

test('a tap that stops a gliding page is for nothing else', async ({ page, site }) => {
  for (const what of ['page', 'enlarged page'] as const) {
    await open(page, site);
    await button(page, 'Number').tap();
    await glide(page, what);
    await page.touchscreen.tap(195, 450);
    await page.waitForTimeout(300);
    await expect(marks(page), what).toHaveCount(0);
    await page.touchscreen.tap(195, 550);
    await expect(marks(page), what).toHaveAccessibleName('Number 1');
  }
});

test('whoever has just typed something finishes it with a single tap', async ({ page, site }) => {
  await open(page, site);
  await button(page, 'Text').tap();
  await page.touchscreen.tap(100, 600);
  await page.keyboard.insertText('Here');
  // With every letter the box grows, and in Chromium it scrolls a little then. The picture beside it does not.
  await glide(page, 'text box');
  await page.touchscreen.tap(300, 400);
  await expect(page.getByRole('textbox')).toBeHidden();
  await expect(marks(page)).toHaveCount(1);
});

test('whoever points with a finger reads what two of them do, where that helps', async ({ page, site }) => {
  await open(page, site);
  await expect(hint(page)).toContainText(`Drag towards what you want to point at. ${TWO_FINGERS}`);
  await button(page, 'Select').tap();
  await expect(hint(page)).toContainText('Click something to move or change it.');
  await expect(hint(page)).not.toContainText(TWO_FINGERS);
  await button(page, 'Pen').tap();
  await expect(hint(page)).toContainText(TWO_FINGERS);
  // All of this one can be seen at once.
  await site.drop(png('small.png', 600, 400, '#ffffff'), page.locator('main'));
  await expect(hint(page)).not.toContainText(TWO_FINGERS);
});

test('it never says so while the window gets another size, if all can be seen in both', async ({ page, site }) => {
  const [wide, narrow] = [{ width: 844, height: 690 }, { width: 390, height: 690 }];
  await page.setViewportSize(wide);
  await site.open('/annotate');
  // As large as it is in the wide window, it would go on below the narrow one.
  await site.drop(png('small.png', 600, 400, '#ffffff'));
  await expect.poll(() => picture(page).boundingBox()).toBeNear({ width: 600 });
  const said = await hint(page).evaluateHandle((hint) => {
    const said = [hint.textContent];
    new MutationObserver(() => said.push(hint.textContent)).observe(hint, { childList: true, characterData: true, subtree: true });
    return said;
  });
  for (const [size, width] of [[narrow, 370], [wide, 600], [narrow, 370]] as const) {
    await page.setViewportSize(size);
    await expect.poll(() => picture(page).boundingBox()).toBeNear({ width });
  }
  expect((await said.jsonValue()).join(' | ')).not.toContain(TWO_FINGERS);
});

test('the picture stays where it is when the hint says more or less', async ({ page, site }) => {
  await open(page, site);
  for (const top of [0, 200]) {
    await scrollTo(page, top);
    const { y } = (await picture(page).boundingBox())!;
    for (const [tool, says] of [['Select', 'Click something'], ['Pen', TWO_FINGERS], ['Select', 'Click something'], ['Hide', TWO_FINGERS]] as const) {
      await button(page, tool).tap();
      await expect(hint(page)).toContainText(says);
      expect((await picture(page).boundingBox())!.y, `${tool}, from ${top}`).toBeCloseTo(y, 0);
    }
  }
});

test('whoever chooses a tool further down reads it there', async ({ page, site }) => {
  await page.clock.install();
  await open(page, site);
  const below = page.locator('.notice-afloat');
  await button(page, 'Box').tap();
  await expect(hint(page)).toContainText(TWO_FINGERS);
  // The hint itself is in sight.
  await expect(below).toBeHidden();

  await scrollTo(page, 300);
  await button(page, 'Select').tap();
  await expect(hint(page)).toContainText('Click something');
  await expect(below).toBeHidden();
  await button(page, 'Arrow').tap();
  await expect(below).toHaveText(TWO_FINGERS);
  await expect(below).toBeInViewport({ ratio: 1 });
  // It lies over the picture, and is in nobody's way there.
  const { x, y, width, height } = (await below.boundingBox())!;
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.localName, [x + width / 2, y + height / 2] as const)).toBe('canvas');
  await page.clock.runFor(10_000);
  await expect(below).toBeHidden();
});

test.describe('without a finger', () => {
  test.skip(({ isMobile }) => isMobile, 'On a phone there always is one');
  test.use({ hasTouch: false });

  test('somebody with a mouse reads nothing of fingers, until one touches the screen', async ({ page, site }) => {
    await open(page, site);
    await expect(hint(page)).toContainText('Drag towards what you want to point at.');
    await button(page, 'Pen').click();
    await expect(hint(page)).toContainText('Draw freely.');
    await expect(hint(page)).not.toContainText(TWO_FINGERS);
    // As on a laptop whose screen can be touched.
    for (const type of ['pointerdown', 'pointerup']) await hint(page).dispatchEvent(type, { pointerType: 'touch', pointerId: 9, isPrimary: true, bubbles: true });
    await expect(hint(page)).toContainText(TWO_FINGERS);
  });
});
