import { expect, test, textFile } from '@jackofsome/e2e';

for (const lines of [1200, 12000]) {
  test(`the numbers of ${lines} lines stay in one piece on a page as narrow as a phone, and on paper`, async ({ page, site }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await site.open('/diff');
    const same = 'the same\n'.repeat(lines - 1);
    await site.drop([textFile('old.txt', `${same}old`), textFile('new.txt', `${same}new`)], page.locator('.text-pane').first());
    const numbers = page.getByRole('cell', { name: String(lines), exact: true });
    await expect(numbers).toHaveCount(2);
    /** In how many rows each of them stands. In two, it would look like the numbers of two lines. */
    const rows = () => numbers.evaluateAll((cells) => cells.map((cell) => {
      const text = document.createRange();
      text.selectNodeContents(cell);
      return new Set([...text.getClientRects()].map(({ top }) => top)).size;
    }));
    expect.soft(await rows(), 'on the screen').toEqual([1, 1]);
    await site.onPaper('A4', async () => expect.soft(await rows(), 'on paper').toEqual([1, 1]));
  });
}
