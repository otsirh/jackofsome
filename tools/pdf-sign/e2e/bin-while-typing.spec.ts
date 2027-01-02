import { expect, pdf, test, type Page } from '@jackofsome/e2e';

const WIDTH = 595;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const items = (page: Page) => page.locator('[data-item]');

test('one Undo brings back what the bin has taken while it was being typed', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  const paper = page.getByRole('region', { name: 'Page 1' });
  const bin = page.locator('[data-draft]').getByRole('button', { name: 'Delete' });

  // Nothing was ever typed in this one.
  await site.clickAt(paper, [100, 200], WIDTH);
  await bin.click();
  await expect(page.locator('[data-draft]')).toHaveCount(0);
  await expect(button(page, 'Undo')).toBeDisabled();

  await site.clickAt(paper, [100, 300], WIDTH);
  await page.keyboard.type('The keys');
  await bin.click();
  await expect(items(page)).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(items(page)).toHaveText('The keys');

  // One that was there before, with more in it.
  await items(page).click();
  await page.keyboard.type(' were handed over');
  await bin.click();
  await expect(items(page)).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(items(page)).toHaveText('The keys were handed over');
  await button(page, 'Redo').click();
  await expect(items(page)).toHaveCount(0);
  for (const text of ['The keys were handed over', 'The keys']) {
    await button(page, 'Undo').click();
    await expect(items(page)).toHaveText(text);
  }
});
