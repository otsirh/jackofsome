import { expect, test, textFile, textOf } from '@jackofsome/e2e';

const before = textFile('Договор.txt', 'Наем: 500 лв.\nСрок: една година\nДепозит: един месец\n');
const after = textFile('Договор (нов).txt', 'Наем: 550 лв.\nСрок: една година\nДепозит: един месец\nБез домашни любимци\n');

test('a text dropped on the home page is compared with a second one', async ({ page, site }) => {
  await site.open('/');
  await site.drop(before);
  await expect(page).toHaveTitle('Compare texts · jackofsome');
  await expect(page.getByRole('textbox', { name: 'Old version' })).toHaveValue(textOf(before));

  await site.drop(after, page.getByRole('textbox', { name: 'New version' }));
  await expect(page.getByRole('status')).toHaveText('1 line changed, 1 added');
  // Only what differs is marked, not the line around it.
  await expect(page.locator('del')).toHaveText(['500']);
  await expect(page.locator('ins').first()).toHaveText('550');
  await expect(page.getByRole('table')).toContainText('Без домашни любимци');
});

test('what a person chose to ignore does not count', async ({ page, site }) => {
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('The total is  10 EUR\nPaid');
  await page.getByRole('textbox', { name: 'New version' }).fill('The Total is 10 EUR\nPaid');
  await expect(page.getByRole('status')).toHaveText('1 line changed');
  await page.getByRole('checkbox', { name: 'Ignore spaces' }).check();
  await expect(page.getByRole('status')).toHaveText('1 line changed');
  await page.getByRole('checkbox', { name: 'Ignore upper and lower case' }).check();
  await expect(page.getByRole('status')).toContainText('No differences to show.');
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/diff');
  await site.expectAccessible({ except: '[aria-pressed=true]' });
  await site.drop(before, page.getByRole('textbox', { name: 'Old version' }));
  await site.drop(after, page.getByRole('textbox', { name: 'New version' }));
  await expect(page.getByRole('table')).toBeVisible();
  await site.expectAccessible({ except: '[aria-pressed=true]' });
});

// In light colours the green of this tool on a tint of itself is 4.35 to 1, and 4.5 is needed: `.btn[aria-pressed]` in the kit.
// Once that is mended, the test above can do without `except`, and this one can go.
test.fail('the button of the chosen view can be read', { tag: '@accessibility' }, async ({ site }) => {
  await site.open('/diff');
  await site.expectAccessible();
});
