import { expect, pdf, png, quarters, test } from '@jackofsome/e2e';
import type { Page } from '@playwright/test';

// What somebody hears who does not see the screen: README, "For somebody who does not see the screen". A screen reader itself
// goes through every tool once a week, in `.github/workflows/aloud.yml`. Here is what can be known without one.

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const onNothing = (page: Page) => page.evaluate(() => document.activeElement === document.body);
const picture = (name: string) => png(name, 300, 200, quarters('#cc2222', '#22cc22', '#2222cc', '#cccc22'));
const TOOLS = [['annotate', 'Box'], ['pdf-pages', 'Undo'], ['pdf-redact', 'Box'], ['pdf-sign', 'Text'], ['resize', 'PNG'], ['pdf-compress', 'Another file']] as const;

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
