import { expect, test } from '@jackofsome/e2e';

test('Undo brings back a text that was deleted, also one that is read the other way than the page', async ({ page, site, browserName }) => {
  test.skip(browserName === 'webkit', 'Under Playwright it takes all typing for one step, in any text box');
  for (const [lang, text] of [['en', 'الإيجار: 500'], ['ar', 'Rent: 500']] as const) {
    await site.open('/diff', { lang });
    const input = page.getByRole('textbox').first();
    await input.click();
    await page.keyboard.insertText(text);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect(input).toHaveValue('');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(input, lang).toHaveValue(text);
  }
});
