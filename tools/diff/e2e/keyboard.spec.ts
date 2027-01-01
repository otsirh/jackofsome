import { expect, test, textFile } from '@jackofsome/e2e';

test('the keyboard goes on with the lines that a button has unfolded, and does not leave them', async ({ page, site, looks }) => {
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
  const first = page.locator('main :focus-visible');
  await expect(first).toContainText('Line 1');
  expect(await top()).toBe(before);
  // Its frame is seen all around it. Outside of the row the edge of the table would cut it off, and the next row cover it.
  const look = await looks.screen(first);
  expect(look.find('#0f766e', 40)).toBeNear({ x: 0, y: 0, width: look.width, height: look.height }, 2);
});

test('the keyboard goes on with the lines that a button has brought, also where there are still more', async ({ page, site }) => {
  await site.putMouseAway();
  await site.open('/diff');
  const lines = Array.from({ length: 2500 }, (_, index) => `Line ${index + 1}`);
  await site.drop([textFile('old.txt', 'Another'), textFile('new.txt', lines.join('\n'))], page.getByRole('textbox').first());
  const more = page.locator('table').getByRole('button');
  for (const [name, first] of [['Show 1501 more lines', 'Line 1000'], ['Show 501 more lines', 'Line 2000']] as const) {
    await expect(more).toHaveText(name);
    await site.tabTo(more);
    await page.keyboard.press('Enter');
    await expect(page.locator('main :focus-visible')).toContainText(first);
  }
  await expect(more).toHaveCount(0);
});
