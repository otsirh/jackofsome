import { expect, readPdf, test, textFile } from '@jackofsome/e2e';

/** More places than the screen shows at first, and a description that is longer than a sheet of paper. */
const places = Array.from({ length: 250 }, (_, index) => `Квартира ${index}`);
const description = Array.from({ length: 1500 }, (_, index) => `дума${index}`).join(' ');
const file = textFile('data.json', JSON.stringify({ описание: description, места: places }));

test.describe('printed', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test print');

  test('the tree is whole and alone, and so is the text', async ({ page, site }) => {
    await site.open('/json');
    await site.drop(file, page.getByRole('textbox', { name: 'JSON' }));
    await expect(page.getByRole('button', { name: 'Show 150 more' })).toBeVisible();
    for (const view of ['Tree', 'Formatted', 'One line']) {
      await page.getByRole('button', { name: view }).click();
      const { pages } = await readPdf(await site.print());
      // Without spaces, as a line may end in the middle of a word.
      const text = pages.map((sheet) => sheet.text).join('').replaceAll(/\s/g, '');
      const count = (pattern: RegExp) => text.match(pattern)?.length;
      expect(count(/Квартира\d+/g), view).toBe(places.length);
      expect(count(/дума\d+/g), view).toBe(1500);
      expect(text, view).not.toMatch(/jackofsome|Formatted|Copy|Show|ValidJSON/);
      for (const { items, width } of pages) expect(Math.max(...items.map((item) => item.x + item.width)), view).toBeLessThan(width);
    }
  });
});

test('paper says how much of a long list is missing on it', async ({ page, site }) => {
  await site.open('/json');
  await site.drop(file, page.getByRole('textbox', { name: 'JSON' }));
  await expect(page.getByRole('button', { name: 'Show 150 more' })).toBeVisible();
  await expect(page.getByText('150 more are not printed')).toBeHidden();
  // Of so few none is missing, unless the browser does not tell the page that it prints. Here it does not.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('150 more are not printed')).toBeVisible();
});

test('on paper there is only what was chosen, and nothing sticks out', async ({ page, site }) => {
  await site.open('/json');
  await site.drop(file, page.getByRole('textbox', { name: 'JSON' }));
  for (const view of ['Tree', 'Formatted', 'One line']) {
    await page.getByRole('button', { name: view }).click();
    for (const format of ['A4', 'Letter'] as const) {
      await site.onPaper(format, async () => {
        await expect(page.locator('header, textarea, select').filter({ visible: true })).toHaveCount(0);
        await expect(page.getByText(/^(Valid JSON|Tree|Copy|Download)$/).filter({ visible: true })).toHaveCount(0);
        await expect(page.getByText('Квартира 249').filter({ visible: true })).toHaveCount(1);
      });
    }
  }
});
