import { expect, test, textFile, type Page } from '@jackofsome/e2e';

/** For how many milliseconds the page stands still at most, from now until something has happened and is on the screen. */
async function longestStop(page: Page, happens: () => Promise<void>): Promise<number> {
  const stops = await page.evaluateHandle(() => {
    const stops = { longest: 0, isOver: false };
    let last = performance.now();
    const look = () => {
      const now = performance.now();
      stops.longest = Math.max(stops.longest, now - last);
      last = now;
      if (!stops.isOver) setTimeout(look);
    };
    look();
    return stops;
  });
  await happens();
  return stops.evaluate(async (stops) => {
    await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn, 100)));
    stops.isOver = true;
    return Math.round(stops.longest);
  });
}

test('thousands of small changes do not hold the page', async ({ page, site }) => {
  // Every sixth line is another one. So nothing is folded: all 30,000 of them stand beside one that has changed.
  const file = (name: string, price: number) =>
    textFile(name, Array.from({ length: 30_000 }, (_, index) => `${index};Maria Petrova;Varna;${index % 6 === 0 ? price : 500};paid`).join('\n'));
  // Not by its role: Playwright would look at every cell for that, and the page would stand still meanwhile.
  const firstRow = page.locator('tr').first();
  await site.open('/diff');
  const slowness = await site.slowness();
  const result = await longestStop(page, async () => {
    await site.drop([file('v1.csv', 600), file('v2.csv', 700)], page.getByRole('textbox').first());
    await expect(firstRow).toContainText('Maria');
  });
  const letters = await longestStop(page, async () => {
    await page.locator('textarea').first().evaluate((box: HTMLTextAreaElement) => {
      box.focus({ preventScroll: true });
      box.setSelectionRange(7, 7);
      document.execCommand('insertText', false, 'nna');
    });
    await expect(firstRow).toContainText('Marianna');
  });
  expect(result, 'the longest stop before the result').toBeLessThan(2000 * slowness);
  expect(letters, 'the longest stop after a few letters').toBeLessThan(1000 * slowness);
});
