import { expect, invoice, pdf, png, quarters, test } from '@jackofsome/e2e';
import type { Page } from '@playwright/test';

// What somebody hears who does not see the screen: README, "For somebody who does not see the screen". A screen reader itself
// goes through every tool once a week, in `.github/workflows/aloud.yml`. Here is what can be known without one.

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const onNothing = (page: Page) => page.evaluate(() => document.activeElement === document.body);
const picture = (name: string) => png(name, 300, 200, quarters('#cc2222', '#22cc22', '#2222cc', '#cccc22'));
const TOOLS = [['annotate', 'Box'], ['pdf-pages', 'Undo'], ['pdf-redact', 'Box'], ['pdf-sign', 'Text'], ['resize', 'PNG'], ['pdf-compress', 'Another file']] as const;

for (const [tool, there] of TOOLS) {
  test(`${tool}: a screen reader that opens a file is led on to what has come`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    const file = /^(annotate|resize)$/.test(tool) ? await picture('photo.png') : await pdf('letter.pdf', ['First', 'Second']);
    await site.pick(file, () => site.pressAloud(button(page, /^Choose/).first()));
    await expect(button(page, there).or(page.getByText(there, { exact: true })).first()).toBeVisible();
    await expect.poll(() => onNothing(page), 'The keyboard is on nothing').toBe(false);
  });
}

test('the keyboard goes on to the next page or picture, whoever has deleted one', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop([await pdf('letter.pdf', ['First', 'Second', 'Third'])]);
  await site.pressAloud(button(page, 'Delete: Page 3'));
  await expect(button(page, 'Delete: Page 2')).toBeFocused();
  await site.pressAloud(button(page, 'Rotate: Page 1'));
  await site.pressAloud(button(page, 'Undo'));
  expect((await site.heard()).slice(-3)).toEqual(['Deleted.', 'Turned to the right.', 'Undone.']);

  await site.open('/resize');
  await site.drop([await picture('one.png'), await picture('two.png')]);
  await site.pressAloud(button(page, 'Remove: two.png'));
  await expect(button(page, 'Remove: one.png')).toBeFocused();
});

test('pressed once more, the button of a tool puts it in the middle, also for a screen reader', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop([await picture('photo.png')]);
  const hint = async () => (await site.heard()).filter((words) => words.startsWith('Drag around a part of the image'));
  await site.pressAloud(button(page, 'Box'));
  // As a whole and in the order in which it is read.
  await expect.poll(hint).toEqual(['Drag around a part of the image. Without a mouse, press Enter and it appears in the middle.']);
  await site.pressAloud(button(page, 'Box'));
  const box = page.getByRole('application', { name: 'Box' });
  await expect(box).toBeFocused();
  const before = (await box.boundingBox())!.x;
  await page.keyboard.press('ArrowRight');
  expect((await box.boundingBox())!.x).toBeGreaterThan(before);
  // Not once more, now that the keyboard has left the button.
  expect(await hint()).toHaveLength(1);
});

test('a screen reader that clicks on a page puts the thing there, although no mouse was pressed before', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('letter.pdf', ['First']));
  await site.pressAloud(button(page, 'Check'));
  await site.pressAloud(page.getByRole('region', { name: 'Page 1' }).locator('[data-tool]'));
  await expect(page.getByRole('application', { name: 'Check' })).toBeVisible();
});

test('what came of it is said once, and nothing twice', async ({ page, site }) => {
  site.expectError(/password/);
  await site.open('/pdf-redact');
  await site.drop([await pdf('letter.pdf', ['First', 'Second'], { password: 'open' })]);
  await page.getByLabel('Password', { exact: true }).fill('open');
  await page.keyboard.press('Enter');
  // A message that is there together with the pages.
  await expect.poll(() => site.heard()).toContainEqual(expect.stringMatching(/password/i));
  await site.pressAloud(button(page, 'Box'));
  await expect(page.getByRole('application', { name: 'Box' })).toBeFocused();
  for (const corner of ['Top left', 'Top right', 'Bottom right', 'Bottom left']) await expect(button(page, `${corner} corner`)).toBeVisible();
  const before = (await site.heard()).length;
  await site.download(button(page, 'Download PDF'));
  await expect.poll(async () => (await site.heard()).slice(before)).toContain('Downloaded and checked');
  const heard = (await site.heard()).slice(before);
  expect(heard).toEqual([...new Set(heard)]);
  expect(heard.join(' ')).toContain('1 page is now a picture');
});

test('of several pictures it is said once how much they take now', async ({ page, site }) => {
  await site.open('/resize');
  await site.drop([await picture('one.png'), await picture('two.png'), await picture('three.png')]);
  await button(page, 'JPG').click();
  await expect(button(page, 'Download all')).toBeEnabled();
  await expect.poll(async () => (await site.heard()).filter((words) => /, now /.test(words)).length).toBeGreaterThan(0);
  const before = (await site.heard()).length;
  await page.getByRole('textbox').nth(1).fill('100');
  await expect.poll(async () => (await site.heard()).slice(before)).toEqual([expect.stringMatching(/^[\d.]+\s[kK]?B, now [\d.]+\s[kK]?B$/)]);
  await site.expectAccessible();
});

test('a form says its new totals, once somebody has left a field and not while they write', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-sign');
  await site.drop(invoice('invoice.pdf', { quantity: '2', price: '5' }));
  const price = page.getByRole('textbox', { name: 'price', exact: true });
  await price.fill('10');
  await page.clock.pauseAt(Date.now() + 60_000);
  await price.press('Tab');
  await expect(page.getByRole('textbox', { name: 'all', exact: true })).toHaveValue('24.00');
  // First it has to say where the keyboard is now.
  expect(await site.heard()).not.toContainEqual(expect.stringContaining('total'));
  await page.clock.runFor(1000);
  await expect.poll(() => site.heard()).toContainEqual(expect.stringMatching(/^amount: 20\.00, .*total: 20\.00, vat: 4\.00, all: 24\.00$/));
});

test('what a button has done is said, where only the eyes could tell', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'The others let no test read what was copied');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await site.open('/diff');
  await page.getByRole('textbox').first().fill('one');
  await page.getByRole('textbox').nth(1).fill('two');
  await site.pressAloud(button(page, 'Swap'));
  await expect.poll(() => site.heard()).toContain('Swapped.');
  await site.open('/json');
  await page.getByRole('textbox').first().fill('{"a": 1}');
  await site.pressAloud(button(page, 'Copy'));
  await expect(button(page, 'Copy')).toHaveText('Copied');
  expect((await site.heard()).filter((words) => words === 'Copied')).toHaveLength(1);
  await site.open('/annotate');
  await site.drop(await picture('photo.png'));
  const before = (await site.heard()).length;
  await site.pressAloud(button(page, 'Copy'));
  await expect(button(page, 'Copy')).toHaveText('Copied');
  // Two seconds later the button says "Copy" again, and nobody needs to hear of that.
  await expect(button(page, 'Copy')).toHaveText('Copy');
  expect((await site.heard()).slice(before)).toEqual(['Copied']);
});
