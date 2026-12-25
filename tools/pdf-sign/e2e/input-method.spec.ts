import { expect, pdf, test } from '@jackofsome/e2e';

test('Escape and Enter are for the input method first, and only then for the text box', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('empty.pdf', ['']));
  const layer = page.getByRole('region', { name: 'Page 1' }).locator('[data-tool]');
  await site.clickAt(layer, [120, 300]);
  const box = page.getByRole('textbox', { name: 'Text' });

  // The word as it sounds, and with Space the way it is written. Escape takes that back.
  await site.compose('n', 'にほん');
  await site.compose(' ', '日本');
  await site.compose('Escape', 'にほん');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('にほん');
  await site.compose(' ', '日本');
  await site.compose('Enter', '日本');
  // With the last letters taken back, the input method is done. Safari says so before the page hears of the key.
  await site.compose('g', 'ご');
  await site.compose('Escape', '');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('日本');

  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(layer.locator('[data-item]')).toHaveText('日本');
});
