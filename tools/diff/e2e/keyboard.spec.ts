import { expect, test } from '@jackofsome/e2e';

test('the keyboard goes on with the lines that a button has unfolded, and does not leave them', async ({ page, site }) => {
  const lines = Array.from({ length: 60 }, (_, index) => `Line ${index + 1}`);
  await site.putMouseAway();
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill(lines.join('\n'));
  await page.getByRole('textbox', { name: 'New version' }).fill([...lines, 'One more'].join('\n'));
  const unfold = page.getByRole('table').getByRole('button');
  await site.tabTo(unfold);
  const top = () => page.evaluate(() => scrollY);
  const before = await top();
  await page.keyboard.press('Enter');
  await expect(unfold).toHaveCount(0);
  await expect(page.locator('main :focus-visible')).toContainText('Line 1');
  expect(await top()).toBe(before);
});
