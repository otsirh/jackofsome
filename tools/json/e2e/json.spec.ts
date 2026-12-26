import { expect, test, textFile, textOf } from '@jackofsome/e2e';

// The long number is one that a program which reads JSON the usual way would change.
const file = textFile('данни.json', '{"id":12345678901234567890,"град":"Варна","tags":["a","b"],"price":1.10}');
const FORMATTED = `{
  "id": 12345678901234567890,
  "град": "Варна",
  "tags": [
    "a",
    "b"
  ],
  "price": 1.10
}`;

test('a JSON file dropped on the home page is laid out and saved, with every digit kept', async ({ page, site }) => {
  await site.open('/');
  await site.drop(file);
  await expect(page).toHaveTitle('Format and check JSON · jackofsome');
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Варна' }).last()).toBeVisible();

  await page.getByRole('button', { name: 'Formatted' }).click();
  await expect(page.locator('pre')).toHaveText(FORMATTED, { useInnerText: true });
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('данни.json');
  expect(textOf(saved)).toBe(FORMATTED);

  await page.getByRole('button', { name: 'One line' }).click();
  expect(textOf(await site.download(page.getByRole('button', { name: 'Download' })))).toBe(textOf(file));
});

test('a mistake is shown where it is', async ({ page, site }) => {
  await site.open('/json');
  const input = page.getByRole('textbox', { name: 'JSON' });
  await input.fill('{\n  "a": 1,\n  "b": 2,\n}');
  await expect(page.getByText('There is an extra comma after the last item.')).toBeVisible();
  await expect(page.getByText('Line 3, column 9')).toBeVisible();
  await page.getByRole('button', { name: 'Show in text' }).click();
  await expect(input).toBeFocused();
  expect(await input.evaluate((element: HTMLTextAreaElement) => element.value.slice(element.selectionStart, element.selectionEnd))).toBe(',');
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await site.expectAccessible();
  await site.drop(file, page.getByRole('textbox', { name: 'JSON' }));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await site.expectAccessible();
});
