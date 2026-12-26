import { expect, test, type Locator } from '@jackofsome/e2e';

test('a screen reader reads out that the text is valid, and not all that is in it', async ({ page, site }) => {
  /** Whether what comes new there is read out by itself. The nearest part that says something about it decides. */
  const isReadOut = (part: Locator) => part.evaluate((element) => element.closest('[aria-live]')?.getAttribute('aria-live') === 'polite');
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('{"a":1,"a":2}');
  expect(await isReadOut(page.getByText('Valid JSON'))).toBe(true);
  expect(await isReadOut(page.getByText('Keys repeated within one object'))).toBe(true);
  expect(await isReadOut(page.getByRole('button', { name: 'a: 1' }))).toBe(false);
  await page.getByRole('button', { name: 'Formatted' }).click();
  expect(await isReadOut(page.locator('pre'))).toBe(false);
  await page.getByRole('textbox', { name: 'JSON' }).fill('{"a":tru}');
  expect(await isReadOut(page.getByText('cannot be here'))).toBe(true);
});
