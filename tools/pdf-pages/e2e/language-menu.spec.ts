import { expect, pdf, test, type Page } from '@jackofsome/e2e';

/** The pages as they are shown. */
const tiles = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });

test('Delete pressed in the language menu leaves the selected pages alone, and Undo works from there', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three']));
  await tiles(page).nth(1).click();
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();

  // This is where the focus is after a language has been chosen.
  await site.languageMenu.focus();
  await page.keyboard.press('Delete');
  await expect(tiles(page)).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // The page has been selected all along.
  await tiles(page).nth(1).press('Delete');
  await expect(tiles(page)).toHaveCount(2);
});
