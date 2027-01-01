import { expect, test, textFile, textOf, type Page, type TestFile } from '@jackofsome/e2e';

const TEXT = '{"id":1,"град":"Варна"}';
/** As an older program on Windows saves it. There every letter of Bulgarian is one byte. */
const inWindows1251: TestFile = { name: 'cities.json', bytes: Buffer.from(TEXT.replace(/[а-я]/gi, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x350)), 'latin1') };
/** What Notepad calls "Unicode". */
const inUtf16: TestFile = { name: 'cities.json', bytes: Buffer.from(`\ufeff${TEXT}`, 'utf16le') };

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const notes = (page: Page) => page.locator('section[aria-live] .notice');

test('JSON in an old encoding can be read, and it is said that other programs will not', async ({ page, site }) => {
  await site.open('/json', { lang: 'bg' });
  await site.drop(inWindows1251, input(page));
  await expect(page.getByText('Валиден JSON')).toBeVisible();
  await expect(notes(page)).toHaveText(/Windows-1251.*UTF-8/);
  const saved = await site.download(page.getByRole('button', { name: 'Свали' }));
  expect(JSON.parse(textOf(saved)), 'the file is in UTF-8, as it says').toEqual(JSON.parse(TEXT));

  await site.drop(textFile('cities.json', TEXT), input(page));
  await expect(input(page)).toHaveValue(TEXT);
  await expect(page.getByText('Валиден JSON')).toBeVisible();
  await expect(notes(page)).toHaveCount(0);
});

test('of a file in UTF-16 nothing is said but that', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await site.drop(inUtf16, input(page));
  // Its byte order mark has to be there, and goes together with the rest.
  await expect(notes(page)).toHaveCount(1);
  await expect(notes(page)).toContainText('This file was read as UTF-16');
  await site.expectAccessible();
});
