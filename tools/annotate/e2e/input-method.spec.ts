import { expect, png, test } from '@jackofsome/e2e';

test('Escape and Enter are for the input method first, and only then for the text box', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('white.png', 600, 400));
  await page.getByRole('button', { name: 'Text' }).click();
  const canvas = page.getByRole('img', { name: 'Image with annotations' });
  await site.clickAt(canvas, [200, 200], 600);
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
  // Opened again, it has the text that is now on the picture.
  await site.clickAt(canvas, [210, 200], 600);
  await expect(box).toHaveValue('日本');
});
