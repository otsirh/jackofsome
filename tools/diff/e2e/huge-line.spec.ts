import { expect, readPdf, test, textFile, type Page } from '@jackofsome/e2e';

/** Milliseconds from the press for the other view, which on a phone is the one with two columns, until all is on the screen. */
const changeView = (page: Page) =>
  page.getByRole('button', { name: /^(Side by side|One column)$/ }).and(page.locator('[aria-pressed=false]')).evaluate(async (button: HTMLElement) => {
    const start = performance.now();
    button.click();
    await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
    return Math.round(performance.now() - start);
  });

test('a huge line does not hold the page', async ({ page, site, browserName }) => {
  // The hardest for Safari is one that is read in both directions, and for Chromium one in letters that its font does not have.
  const line = browserName === 'webkit'
    ? 'Наемът се плаща до пето число, the rent is paid by the fifth, يدفع الإيجار قبل اليوم الخامس. '.repeat(2000)
    : 'يدفع الإيجار قبل اليوم الخامس من كل شهر. '.repeat(5000);
  await site.open('/diff');
  const slowness = await site.slowness();
  await site.drop([textFile('old.txt', 'Наем'), textFile('new.txt', `Наем\n${line}`)], page.getByRole('textbox').first());
  await expect(page.getByRole('status')).toHaveText('1 added');
  expect(await changeView(page)).toBeLessThan(1500 * slowness);
  await expect(page.getByRole('table')).toContainText(line);
});

test('thousands of marks in one line do not hold the page either', async ({ page, site }) => {
  const words = Array.from({ length: 10_000 }, (_, index) => `дума${index}`);
  await site.open('/diff');
  const slowness = await site.slowness();
  // With spaces where no row can end, the hardest for Safari.
  await site.drop([textFile('old.txt', words.join(' ')), textFile('new.txt', words.join('\u00a0'))], page.getByRole('textbox').first());
  await expect(page.getByRole('status')).toHaveText('1 line changed');
  await expect(page.locator('ins')).toHaveCount(9_999);
  expect(await changeView(page)).toBeLessThan(4000 * slowness);
  await expect(page.locator('ins')).toHaveCount(9_999);
});

test('a line that is longer than a sheet of paper goes on on the next one', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test print');
  const words = Array.from({ length: 2000 }, (_, index) => `дума${index}`);
  await site.open('/diff');
  await site.drop([textFile('old.txt', 'Наем'), textFile('new.txt', `Наем\n${words.join(' ')}`)], page.getByRole('textbox').first());
  await expect(page.getByRole('status')).toHaveText('1 added');
  const { pages } = await readPdf(await site.print());
  expect(pages.length).toBeGreaterThan(1);
  // Were it cut off at the end of a sheet, the row there would be on both, or on none.
  expect(pages.flatMap(({ text }) => text.match(/дума\d+/g) ?? [])).toEqual(words);
});
