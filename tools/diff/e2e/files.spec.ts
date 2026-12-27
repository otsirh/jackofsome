import { expect, test, textFile, type Page, type TestFile } from '@jackofsome/e2e';

const PRICES = 'Name;Price\nЧай;5\nКафе;7\n';
const prices = textFile('prices.csv', PRICES);
/** As Excel saves it, with a byte order mark in front. */
const marked = textFile('prices.csv', `\ufeff${PRICES}`);
const inUtf16: TestFile = { name: 'prices.csv', bytes: Buffer.from(`\ufeff${PRICES}`, 'utf16le') };
/** As old programs do, with one byte for a Cyrillic letter. */
const inOld: TestFile = { name: 'prices.csv', bytes: Uint8Array.from(PRICES, (letter) => (letter > '\x7f' ? letter.codePointAt(0)! - 0x350 : letter.codePointAt(0)!)) };

const older = (page: Page) => page.getByRole('textbox', { name: 'Old version' });
const newer = (page: Page) => page.getByRole('textbox', { name: 'New version' });
/** All that is said above the lines, or the first sentence of each paragraph. */
const said = (page: Page) => page.locator('main [role=status] p, main [role=status] + [aria-live=polite] p');
const expectSaid = (page: Page, sentences: string[]) =>
  expect.poll(async () => (await said(page).allTextContents()).map((text) => text.split(/(?<=[.)]) (?=[A-Z])/)[0])).toEqual(sentences);

const ONLY_TEXTS = 'The texts are exactly the same, but the files are not.';
const SAME = 'The texts are exactly the same.';

test('two files with the same text are not called the same if only one of them starts with a byte order mark, and it says which', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(marked, older(page));
  await site.drop(prices, newer(page));
  await expectSaid(page, [ONLY_TEXTS, 'Only the old version starts with a byte order mark (BOM).']);
  await expect(said(page).last()).toContainText('nobody sees it in the text');
  // It is not a part of any line.
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Swap' }).click();
  await expectSaid(page, [ONLY_TEXTS, 'Only the new version starts with a byte order mark (BOM).']);
  await site.drop(marked, older(page));
  await expectSaid(page, [SAME]);
});

test('beside another difference it is said of the files as well, and only that difference is marked', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(textFile('prices.csv', `\ufeff${PRICES.replace('5', '6')}`), older(page));
  await site.drop(prices, newer(page));
  await expectSaid(page, ['1 line changed', 'Only the old version starts with a byte order mark (BOM).']);
  await expect(page.locator('del, ins')).toHaveText(['6', '5']);
});

test('a byte order mark that was pasted is in the text, and nothing is said of it twice', async ({ page, site }) => {
  await site.open('/diff');
  await newer(page).fill(`\ufeff${PRICES}`);
  // The file has it too, and there it is in front of the text.
  await site.drop(marked, older(page));
  await expectSaid(page, [SAME]);
  await site.drop(prices, older(page));
  await expectSaid(page, ['1 line changed']);
  await expect(page.getByRole('note')).toHaveText(['invisible character (U+FEFF) ']);
});

test('files in different encodings are not called the same, and it says what they were read as', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(inOld, older(page));
  await site.drop(prices, newer(page));
  await expectSaid(page, [ONLY_TEXTS, 'The files are in different encodings: the old version was read as Windows-1251, and the new one as UTF-8.']);
  await site.drop(inUtf16, older(page));
  await expectSaid(page, [ONLY_TEXTS, 'The files are in different encodings: the old version was read as UTF-16LE, and the new one as UTF-8.']);
  // What is typed or pasted has no encoding.
  await newer(page).fill('');
  await newer(page).fill(PRICES);
  await expectSaid(page, [SAME]);
});

test('where something else differs, it is said that the line ends do too', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(textFile('prices.csv', PRICES.replaceAll('\n', '\r\n')), older(page));
  await site.drop(textFile('prices.csv', PRICES.replace('5', '6')), newer(page));
  await expectSaid(page, ['1 line changed', 'The line endings differ too (lines in the new version: 1–3).']);
  // Once the rest is mended, there is nothing else.
  await newer(page).evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(box.value.indexOf('6'), box.value.indexOf('6') + 1));
  await newer(page).pressSequentially('5');
  await expectSaid(page, ['No differences to show.']);
  await expect(said(page)).toContainText('The texts differ only in line endings');
  // A text box gives what is pasted line ends of its own.
  await older(page).fill('');
  await older(page).fill(PRICES.replace('5', '6'));
  await expectSaid(page, ['1 line changed']);
});

test('a screen reader does not hear again what is said of the files each time that a letter changes the lines', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(marked, older(page));
  await site.drop(inOld, newer(page));
  await expectSaid(page, [
    ONLY_TEXTS, 'Only the old version starts with a byte order mark (BOM).', 'The files are in different encodings: the old version was read as UTF-8, and the new one as Windows-1251.',
  ]);
  const ofFiles = page.locator('[role=status] + [aria-live=polite]');
  const changes = await ofFiles.evaluateHandle((place) => {
    const seen: MutationRecord[] = [];
    new MutationObserver((records) => void seen.push(...records)).observe(place, { childList: true, characterData: true, subtree: true });
    return seen;
  });
  await newer(page).press('End');
  await newer(page).pressSequentially('!');
  // This alone is read out: the status is read out as a whole.
  await expect(page.getByRole('status')).toHaveText('1 line changed');
  expect(await changes.evaluate((seen) => seen.length)).toBe(0);
});

test('everyone can read it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(marked, older(page));
  await site.drop(inOld, newer(page));
  await expect(said(page)).toHaveCount(3);
  await site.expectAccessible();
  await site.onPaper('A4', async () => {
    for (const sentence of await said(page).all()) await expect(sentence).toBeVisible();
  });
});
