import { expect, test, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const input = (page: Page) => page.getByRole('textbox');
const path = (page: Page) => page.locator('[class*="_path_"]');

/** How far down on the page each button in the tree is. */
const places = (page: Page) => (
  page.getByRole('listitem').getByRole('button').evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top + scrollY)))
);

async function openTree(page: Page, value: unknown): Promise<void> {
  await input(page).fill(JSON.stringify(value));
  await expect(page.getByRole('listitem').first()).toBeVisible();
}

/** The clipboard of the computer stays out of this, and so does what each browser asks before it lets a page write there. */
const letCopy = (page: Page) => page.evaluate(() => {
  navigator.clipboard.writeText = async () => {};
});

/** Three times this one is a path that does not fit above the tree at any width. */
const LONG = 'one of those keys that are a whole sentence, and longer than a phone is wide';

for (const [screen, width] of [['a wide', 1200], ['a narrow', 320]] as const) {
  test(`a click on a row moves nothing on ${screen} screen, and the second one of a double click meets the same row`, async ({ page, site }) => {
    await page.clock.install();
    await page.setViewportSize({ width, height: 800 });
    await site.open('/json');
    await openTree(page, { list: [1, 2], city: 'Varna', [LONG]: { [LONG]: { [LONG]: true } } });
    await button(page, `Expand ${LONG}`).click();
    // In Russian the buttons beside the path are the longest, and in Arabic everything is the other way round.
    for (const lang of ['en', 'ru', 'ar'] as const) {
      await site.chooseLanguage(lang);
      // With any change in the text the selection goes, so in each language the first click is one with nothing selected.
      await input(page).press('Space');
      await expect(path(page)).toBeHidden();
      const before = await places(page);
      for (const [row, says] of [
        [button(page, 'city: "Varna"'), 'city'],
        [button(page, `${LONG}: true`), `["${LONG}"]["${LONG}"]["${LONG}"]`],
        [button(page, '1: 2'), 'list[1]'],
      ] as const) {
        await row.click();
        expect(await places(page)).toEqual(before);
        await row.dblclick();
        await expect(path(page)).toHaveText(says);
        // On a narrow screen the next row is scrolled to where this one was, and pressed sooner, that is a double click.
        await page.clock.runFor(600);
      }
      // All of it has no path that could be copied, and still nothing moves.
      await page.getByRole('listitem').first().getByRole('button').nth(1).click();
      await expect(path(page)).not.toHaveText('list[1]');
      expect(await places(page)).toEqual(before);
    }
  });
}

test('a row stays where it is when it is unfolded, also on a narrow screen with room to spare', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await site.open('/json');
  await openTree(page, [[Array.from({ length: 20 }, (_, index) => index)]]);
  const before = await places(page);
  await button(page, 'Expand 0').click();
  await expect(button(page, '19: 19')).toBeVisible();
  expect((await places(page)).slice(0, before.length)).toEqual(before);
});

test('the button that says "Copied" for two seconds moves nothing with that', async ({ page, site }) => {
  // Here the bar has just enough room for "Copy".
  await page.setViewportSize({ width: 880, height: 800 });
  await site.open('/json');
  await openTree(page, { city: 'Varna' });
  await letCopy(page);
  const [before, box] = [await places(page), await button(page, 'Copy').boundingBox()];
  await button(page, 'Copy').click();
  await expect(button(page, 'Copied')).toBeVisible();
  expect(await button(page, 'Copied').boundingBox()).toEqual(box);
  expect(await places(page)).toEqual(before);
});

test('a button says "Copied" only of the row it was pressed for', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/json');
  await openTree(page, { city: 'Varna', year: 2026 });
  await letCopy(page);
  await button(page, 'city: "Varna"').click();
  // The two seconds do not pass any more.
  await page.clock.pauseAt(Date.now() + 60_000);
  await button(page, 'Copy value').click();
  await expect(button(page, 'Copied')).toBeVisible();
  await button(page, 'year: 2026').click();
  await expect(button(page, 'Copy value')).toBeVisible();
  await expect(button(page, 'Copied')).toHaveCount(0);
});

test('the line above the tree does not lie over the row that the keyboard goes back to', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await site.open('/json');
  await openTree(page, Array.from({ length: 60 }, (_, index) => index));
  const row = (index: number) => button(page, `${index}: ${index}`);
  await row(30).click();
  // Just below the line. The rows before it are in the window too, but where the line is, and a browser would leave them there.
  await row(30).evaluate((element) => {
    scrollBy(0, element.getBoundingClientRect().top - 110);
    element.focus({ preventScroll: true });
  });
  for (const index of [29, 28, 27]) {
    await site.tabTo(row(index));
    const isSeen = await row(index).evaluate((element) => {
      const { x, y } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + 4, y + 2));
    });
    expect(isSeen, `Row ${index}`).toBe(true);
  }
});

test('of a click on a row a screen reader hears the path, and not the buttons beside it again', async ({ page, site }) => {
  await site.open('/json');
  await openTree(page, { city: 'Varna', list: [1, 2] });
  await button(page, 'city: "Varna"').click();
  // It reads out what comes new into this part of the page.
  const news = await page.locator('section[aria-live]').evaluateHandle((result) => {
    const texts: string[] = [];
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) texts.push(...(type === 'childList' ? [...addedNodes] : [target]).map((node) => node.textContent!));
    }).observe(result, { subtree: true, childList: true, characterData: true });
    return texts;
  });
  await button(page, '1: 2').click();
  await expect(path(page)).toHaveText('list[1]');
  await button(page, '{ } 2 keys').click();
  await expect(path(page)).toHaveText('everything');
  expect(await news.jsonValue()).toEqual(['list[1]', 'everything']);
});
