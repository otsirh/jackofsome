import { expect, test, textFile, textOf, type Page, type TestFile } from '@jackofsome/e2e';

const TEXT = '{"град":"Варна"}';
const marked = textFile('cities.json', `\ufeff${TEXT}`);
const inUtf16: TestFile = { name: 'cities.json', bytes: Buffer.from(`\ufeff${TEXT}`, 'utf16le') };

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const mark = (page: Page) => page.getByText('byte order mark (BOM)');

test('JSON that starts with a byte order mark is valid, and it is said that many programs refuse it', async ({ page, site }) => {
  await site.open('/json');
  await site.drop(marked, input(page));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  // It is said once, and it is no mistake.
  await expect(mark(page)).toHaveCount(1);
  await expect(page.locator('.error')).toHaveCount(0);
  await expect(page.getByText('U+FEFF')).toHaveCount(0);

  await site.drop(textFile('cities.json', TEXT), input(page));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await expect(mark(page)).toHaveCount(0);
  // What is pasted has it as its first character.
  await input(page).fill(`\ufeff${TEXT}`);
  await expect(mark(page)).toHaveCount(1);
  await expect(page.getByText('U+FEFF')).toHaveCount(0);
});

test('what is copied and downloaded has no byte order mark, as it says', async ({ page, site }) => {
  await site.open('/json');
  // Only Chromium lets a test look into the clipboard.
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => void document.documentElement.setAttribute('data-copied', text);
  });
  await page.getByRole('button', { name: 'One line' }).or(input(page)).first().waitFor();
  for (const [file, note] of [[marked, mark(page)], [inUtf16, page.getByText('was read as UTF-16')]] as const) {
    await site.drop(file, input(page));
    await expect(note).toBeVisible();
    await page.getByRole('button', { name: 'One line' }).click();
    expect(textOf(await site.download(page.getByRole('button', { name: 'Download' })))).toBe(TEXT);
    await page.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-copied', TEXT);
    await page.evaluate(() => document.documentElement.removeAttribute('data-copied'));
  }
});

test('everyone can read it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await site.drop(marked, input(page));
  await expect(mark(page)).toBeVisible();
  await site.expectAccessible();
});
