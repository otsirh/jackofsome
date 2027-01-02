import { expect, png, test } from '@jackofsome/e2e';

test('a text that is being typed stays open while the person looks something up in another window', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(png('screen.png', 400, 300, '#ffffff'));
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await site.clickAt(page.locator('main canvas'), [100, 100], 400);
  const box = page.locator('[data-draft] textarea');
  // The page hears that the focus goes, and it is still there for it.
  await box.dispatchEvent('focusout');
  await page.keyboard.type('Sofia ');
  await box.dispatchEvent('focusout');
  await page.keyboard.type('1000');
  await expect(box).toHaveValue('Sofia 1000');
});
