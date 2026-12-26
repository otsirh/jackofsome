import { expect, test, type Page } from '@jackofsome/e2e';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });

test('Undo brings back a text that was deleted, also on a page in Arabic', async ({ page, site, browserName }) => {
  test.skip(browserName === 'webkit', 'Under Playwright it takes all typing for one step, in any text box');
  await site.open('/json', { lang: 'ar' });
  const text = '{"city": "Varna"}';
  await input(page).click();
  await page.keyboard.insertText(text);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(input(page)).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(input(page)).toHaveValue(text);
});

test('the hint in the empty box begins at the right in Arabic, although the box does not', async ({ page, site, looks }) => {
  await site.open('/json', { lang: 'ar' });
  const { width } = (await input(page).boundingBox())!;
  // All that is not white in the first lines: a thin letter is pale at its edges. The corner by which the box is made larger is further down.
  const hint = (await looks.screen(input(page))).part({ x: 0, y: 0, width: Math.floor(width), height: 80 }).find('#000000', 200);
  expect(hint).not.toBeNull();
  expect(width - hint!.x - hint!.width).toBeLessThan(20);
});
