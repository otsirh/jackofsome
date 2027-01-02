import { ageBrowser, expect, readPdf, test, textFile, type Page, type PdfPage, type Site, type TestFile } from '@jackofsome/e2e';

const same = (count: number) => Array.from({ length: count }, (_, index) => `Член ${index + 1}. Без промяна.`);
const before = textFile('Договор.txt', ['Наем: 500 лв.', 'Срок: една година', ...same(40)].join('\n'));
/** More lines than the screen shows at first. Every third one takes several lines on paper, and says where it begins and ends. */
const annex = Array.from({ length: 1200 }, (_, index) => (index % 3 ? `Точка ${index}.` : `От ${index} ${'и така нататък '.repeat(20)}до ${index}.`));
/** Its name does not fit on one line, and has no spaces where it could go on to the next. */
const after = textFile(`Договор_${'за_наем_на_апартамент_'.repeat(5)}нов.txt`, ['Наем: 550 лв.', 'Срок: една година', ...same(40), ...annex].join('\n'));

async function compare(page: Page, site: Site, older: TestFile, newer: TestFile): Promise<void> {
  await site.open('/diff');
  await site.drop(older, page.getByRole('textbox', { name: 'Old version' }));
  await site.drop(newer, page.getByRole('textbox', { name: 'New version' }));
}

/** What was found on the sheets, with the number of the sheet that each is on. */
const find = (pages: PdfPage[], pattern: RegExp) =>
  pages.flatMap(({ text }, sheet) => [...text.matchAll(pattern)].map(([, found]) => [Number(found), sheet] as const));

test.describe('printed', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test print');

  test('a comparison says what was compared, and has every line that differs', async ({ page, site }) => {
    await compare(page, site, before, after);
    await expect(page.getByRole('status')).toHaveText('1 line changed, 1200 added');
    // The page says how many lines differ a moment before it shows them.
    await expect(page.getByRole('button', { name: 'Show 35 more unchanged lines' })).toBeVisible();
    const { pages } = await readPdf(await site.print());

    const [first] = pages;
    expect(first!.text.replaceAll(/\s/g, '')).toContain(`Oldversion${before.name}Newversion${after.name}1linechanged,1200added`);
    // The unchanged lines are folded as they are on the screen, and the paper says how many there are.
    expect(first!.text).toContain('35 unchanged lines');
    const whole = pages.map(({ text }) => text).join('\n');
    for (const button of ['Swap', 'Ignore spaces', 'One column', 'Clear', 'Open file', 'Show', 'jackofsome']) expect(whole).not.toContain(button);

    const begins = find(pages, /От (\d+) /g);
    const ends = find(pages, /до\s+(\d+)\./g);
    expect([...find(pages, /Точка (\d+)\./g), ...begins].map(([index]) => index).sort((a, b) => a - b)).toEqual(annex.map((_, index) => index));
    // No line is parted between two sheets.
    expect(ends).toEqual(begins);
    for (const { items, width } of pages) expect(Math.max(...items.map((item) => item.x + item.width))).toBeLessThan(width);
  });
});

for (const isOld of [false, true]) {
  test(`on paper there is only the result, and no line sticks out${isOld ? ', in an old browser too' : ''}`, async ({ page, site }) => {
    if (isOld) await ageBrowser(page);
    const last = page.locator('td', { hasText: 'Точка 1199.' });
    await compare(page, site, before, after);
    await expect(page.getByRole('status')).toHaveText('1 line changed, 1200 added');
    for (const view of ['One column', 'Side by side']) {
      await page.getByRole('button', { name: view }).click();
      // The sentence above the result comes first. Nobody prints before the result is there as well.
      await expect(page.getByRole('button', { name: 'Show 207 more lines' })).toBeVisible();
      for (const format of ['A4', 'Letter'] as const) {
        await site.onPaper(format, async () => {
          await expect(page.locator('header, textarea, button, select, label').filter({ visible: true })).toHaveCount(0);
          await expect(page.getByText(after.name)).toBeVisible();
          await expect(page.getByText('35 unchanged lines', { exact: true })).toBeVisible();
          await expect(last).toBeVisible();
        });
      }
      // What was there only for the paper is gone again.
      await expect(last).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Show 207 more lines' })).toBeVisible();
    }
  });
}

test('paper says what is missing on it', async ({ page, site }) => {
  // An old browser, too, has to say which of the two is chosen, and not the other one.
  await ageBrowser(page);
  await compare(page, site, before, after);
  await page.getByRole('checkbox', { name: 'Ignore spaces' }).check();
  await expect(page.getByRole('button', { name: 'Show 207 more lines' })).toBeVisible();
  await expect(page.getByText('207 more lines are not printed')).toBeHidden();
  // Of so many lines none is missing, unless the browser does not tell the page that it prints. Here it does not.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('207 more lines are not printed')).toBeVisible();
  await expect(page.getByText('Ignore spaces')).toBeVisible();
  await expect(page.getByText('Ignore upper and lower case')).toBeHidden();
});

test('paper names a file only until somebody changes its text', async ({ page, site }) => {
  await compare(page, site, before, textFile('Нов.txt', 'Наем: 550 лв.'));
  const names = page.locator('p:has(bdi)');
  await expect(names).toHaveText(['Old version Договор.txt', 'New version Нов.txt']);
  await page.getByRole('button', { name: 'Swap' }).click();
  await expect(names).toHaveText(['Old version Нов.txt', 'New version Договор.txt']);
  await page.getByRole('textbox', { name: 'Old version' }).fill('Наем: 600 лв.');
  await expect(names).toHaveText(['New version Договор.txt']);
});

/** On other screens the background is enough, and a line through figures makes just those hard to read that somebody compares. */
test('what was taken out is struck out on paper and in forced colours, and nowhere else', async ({ page, site, browserName }) => {
  await compare(page, site, before, after);
  const expectLines = async (through: string, under: string) => {
    await expect(page.locator('del')).toHaveCSS('text-decoration-line', through);
    await expect(page.locator('ins')).toHaveCSS('text-decoration-line', under);
  };
  for (const view of ['One column', 'Side by side']) {
    await page.getByRole('button', { name: view }).click();
    await expectLines('none', 'none');
    await site.onPaper('A4', () => expectLines('line-through', 'underline'));
  }
  // Safari has no forced colours.
  if (browserName !== 'webkit') {
    await page.emulateMedia({ forcedColors: 'active' });
    await expectLines('line-through', 'underline');
  }
});
