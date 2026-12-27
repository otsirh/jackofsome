import { expect, test, type Page } from '@jackofsome/e2e';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The line above the tree: the path of the row that was clicked, or why there is none. */
const path = (page: Page) => page.locator('[class*="_path_"]');
const noPath = (key: string) => `This row has no path, because the key ${key} is repeated further down.`;

/** Only Chromium lets a test look into the clipboard. */
const keepCopies = (page: Page) => page.evaluateHandle(() => {
  const copies: string[] = [];
  navigator.clipboard.writeText = async (text) => void copies.push(text);
  return copies;
});

test('of a key that is there twice only the row that was clicked is marked, and only its own path and value can be copied', async ({ page, site }) => {
  await site.open('/json');
  const copies = await keepCopies(page);
  await input(page).fill('{"a": 1, "a": 2, "b": {"c": 3}, "b": {"c": 4}}');
  await expect(button(page, 'a: 1')).toBeVisible();
  const place = await button(page, 'c: 4').boundingBox();
  // Every program takes the last one of two, so that is where a path leads. With the first of them goes all that is in it.
  for (const [row, says, isThere] of [
    ['a: 1', noPath('a'), false],
    ['a: 2', 'a', true],
    ['c: 3', noPath('b'), false],
    ['c: 4', 'b.c', true],
  ] as const) {
    await button(page, row).click();
    await expect(page.locator('[data-selected]')).toHaveText([row]);
    await expect(path(page)).toHaveText(says);
    await button(page, 'Copy value').click();
    if (isThere) await button(page, 'Copy path').click();
    else await expect(button(page, 'Copy path')).toBeDisabled();
  }
  expect(await copies.jsonValue()).toEqual(['1', '2', 'a', '3', '4', 'b.c']);
  expect(await button(page, 'c: 4').boundingBox()).toEqual(place);
});

test('a screen reader hears of each row that no path leads there, and a second click on it is no news', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill('{"a": 1, "a": 2, "a": 3}');
  await button(page, 'a: 3').click();
  const news = await page.locator('section[aria-live]').evaluateHandle((result) => {
    const texts: string[] = [];
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) texts.push(...(type === 'childList' ? [...addedNodes] : [target]).map((node) => node.textContent!));
    }).observe(result, { subtree: true, childList: true, characterData: true });
    return texts;
  });
  for (const row of ['a: 1', 'a: 2', 'a: 2', 'a: 3']) {
    await button(page, row).click();
    await expect(page.locator('[data-selected]')).toHaveText([row]);
  }
  expect(await news.jsonValue()).toEqual([noPath('a'), noPath('a'), 'a']);
});

test('a key that nobody can see all of is called what JSON writes for it, wherever it stands', async ({ page, site }) => {
  await site.open('/json');
  const copies = await keepCopies(page);
  const names = ['""', '"a "', String.raw`"x\ny"`, String.raw`"z\u200b"`];
  for (const name of names) {
    // In the text of the last one the character itself stands.
    const key = name.replace(String.raw`\u200b`, '\u200b');
    await input(page).fill(`{${key}: [1], ${key}: 2}`);
    await expect(page.getByText('Keys repeated within one object').locator('..'))
      .toHaveText(`Keys repeated within one object: ${name}. Most programs keep only the last value.`);
    await expect(button(page, `Collapse ${name}`)).toBeVisible();
    await button(page, `${name}: [ ] 1 item`).click();
    await expect(path(page)).toHaveText(noPath(name));
    await button(page, `${name}: 2`).click();
    await expect(path(page)).toHaveText(`[${name}]`);
    await button(page, 'Copy path').click();
  }
  expect(await copies.jsonValue()).toEqual(names.map((name) => `[${name}]`));
});

test('everyone can read why there is no path', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill('{"a": 1, "a": 2}');
  await button(page, 'a: 1').click();
  await expect(path(page)).toHaveText(noPath('a'));
  await site.expectAccessible();
});
