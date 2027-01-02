import { degrees } from '@cantoo/pdf-lib';
import { expect, pdf, test, type Box, type Page, type Place } from '@jackofsome/e2e';
import { expectSame, linesAt, linesInFile, linesOnScreen, type Row } from './lines.ts';

// Whoever sees badly can tell the browser how large letters usually are to be, and have it draw none smaller than they can
// read. It does so with the buttons and the messages, but what stands on a page is a picture of the file, and there it is as
// large as it comes out.

test.skip(({ browserName }) => browserName !== 'firefox', 'Chromium reads this from a profile, and only the whole one does. In WebKit a test cannot set it');
// Firefox has these sizes for each kind of letters, and goes by the language of the page.
test.use({
  launchOptions: { firefoxUserPrefs: { 'font.size.variable.x-western': 32, 'font.minimum-size.x-western': 24, 'font.minimum-size.x-cyrillic': 40 } },
  deviceScaleFactor: 2,
});

const [WIDTH, HEIGHT] = [595, 400];
const RENT = 'The tenant pays the rent by bank transfer on the first working day of every month, with the costs for water and the lift.';

/** From the top left corner of the page, in points. */
const FIELDS: { name: string; box: Box; value: string; lines?: boolean; right?: boolean; cells?: number; isTurned?: boolean }[] = [
  { name: 'one line', box: { x: 20, y: 10, width: 250, height: 20 }, value: 'by bank transfer' },
  { name: 'one line on the right', box: { x: 20, y: 40, width: 250, height: 20 }, value: 'by bank transfer', right: true },
  { name: 'lines', box: { x: 20, y: 70, width: 250, height: 80 }, value: RENT, lines: true },
  { name: 'cells', box: { x: 20, y: 160, width: 200, height: 20 }, value: '8068096068', cells: 10 },
  // It is read from the bottom to the top. With nothing between its letters, they are one line on the page too.
  { name: 'a turned line', box: { x: 20, y: 230, width: 20, height: 150 }, value: '________', isTurned: true },
];
/** Low enough for the buttons that come with them to be above them. */
const TEXTS: { name: string; at: Place; value: string; count: number }[] = [
  { name: 'a text on the page', at: [310, 80], value: `${RENT} ${RENT}`, count: 5 },
  { name: 'Arabic on the page', at: [583, 220], value: 'يدفع المستأجر الإيجار الشهري بحوالة\nمصرفية في أول يوم عمل من كل شهر،\nمع تكاليف الماء والمصعد والتدفئة.', count: 3 },
];
const PARTS = [
  ...FIELDS.filter(({ cells }) => !cells),
  // Each letter by itself. It is in the middle of its cell, but those of the browser are not quite as wide as those in the file.
  ...[...FIELDS[3]!.value].map((_, index) => ({ name: `cell ${index + 1}`, box: { x: 20 + 20 * index, y: 160, width: 20, height: 20 } })),
  ...TEXTS.flatMap(({ name, at: [, y], count }) => linesAt(name, { x: 300, y, width: 294 }, count)),
];

/** Without the arrow at its end, which is only on the screen. There a list has a look of its own, but its letters are as large as in the file. */
const LIST = { name: 'a list', box: { x: 20, y: 190, width: 200, height: 20 }, value: 'Plovdiv' };
const widthOf = ([line]: Row[]) => line!.right - line!.left;

const paper = (page: Page) => page.getByRole('region').first();

test('what stands on the page is as large as in the file, whatever size of letters is set in the browser', async ({ page, site, looks }) => {
  // The page is seen as a whole, also in the narrow window.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    size: [WIDTH, HEIGHT],
    draw: (page, { doc, font }) => {
      for (const { name, box: { x, y, width, height }, lines, right, cells, isTurned } of FIELDS) {
        const field = doc.getForm().createTextField(name);
        if (lines) field.enableMultiline();
        if (right) field.setAlignment(2);
        if (cells) field.setMaxLength(cells);
        if (cells) field.enableCombing();
        const place = { x, y: HEIGHT - y - height, width, height };
        // The library turns a field around its corner.
        if (isTurned) Object.assign(place, { x: x + width, width: height, height: width, rotate: degrees(90) });
        field.addToPage(page, { ...place, font, borderWidth: 0 });
        field.setFontSize(12);
      }
      const list = doc.getForm().createDropdown(LIST.name);
      list.setOptions(['Sofia', LIST.value]);
      const { x, y, width, height } = LIST.box;
      list.addToPage(page, { x, y: HEIGHT - y - height, width: width + 50, height, font, borderWidth: 0 });
      list.setFontSize(12);
    },
  }]));
  const download = page.getByRole('button', { name: 'Download PDF' });
  const label = await download.evaluate((button) => {
    const text = document.createRange();
    text.selectNodeContents(button);
    return text.getBoundingClientRect().height;
  });
  expect(label, 'How high the letters on a button are').toBeGreaterThan(24);

  for (const { name, value } of FIELDS) await page.getByRole('textbox', { name, exact: true }).fill(value);
  await page.getByRole('combobox', { name: LIST.name }).selectOption(LIST.value);
  for (const { at, value } of TEXTS) {
    await page.getByRole('button', { name: 'Text' }).click();
    await site.clickAt(paper(page), at, WIDTH);
    await page.keyboard.insertText(value);
    await page.keyboard.press('Escape');
  }
  /** Takes the frame from what was chosen last. */
  const leave = async () => {
    await page.keyboard.press('Escape');
    await site.clickAt(paper(page), [5, HEIGHT - 5], WIDTH);
    await page.mouse.move(1, 1);
  };
  await leave();
  const saved = await linesInFile(looks, await site.download(download), [...PARTS, LIST]);
  expect(saved.map(({ length }) => length)).toEqual([1, 1, 3, 1, ...Array(10).fill(1), 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1]);
  const expectAsSaved = async (where: string, height?: number) => {
    const seen = await linesOnScreen(page, looks, [...PARTS, LIST], WIDTH);
    expectSame(saved, seen, PARTS, where, height);
    expect.soft(Math.abs(widthOf(seen.at(-1)!) - widthOf(saved.at(-1)!)), `How many points the text in a list is wider or narrower ${where}`).toBeLessThan(1);
  };
  await expectAsSaved('on the screen');

  for (const [index, { name }] of TEXTS.entries()) {
    await page.locator('[data-item]').nth(index).click();
    await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused();
    await expectAsSaved(`while “${name}” is written`);
    await leave();
  }

  await site.chooseLanguage('bg');
  await expectAsSaved('on a page in Bulgarian');
  // As on a phone, where a point is less than a pixel. Browsers put letters on whole ones from top to bottom.
  await page.setViewportSize({ width: 390, height: 1200 });
  await expect.poll(async () => (await paper(page).boundingBox())!.width).toBeLessThan(390);
  await expectAsSaved('in a narrow window', 1.5);
});

test('the last line of a text stays at its height when the window gets wider while somebody types it', async ({ page, site }) => {
  await page.setViewportSize({ width: 400, height: 1400 });
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', Array.from({ length: 6 }, (_, index) => `Clause ${index + 1}`)));
  const sheet = page.getByRole('region', { name: 'Page 3', exact: true });
  await sheet.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.mouse.click(200, 900);
  await page.keyboard.insertText('One\nTwo\nThree');
  /** The middle of the line, as a share of the way from the toolbar to the lower end of the window. */
  const height = () => page.locator('[data-draft]').evaluate((text) => {
    const { bottom, height } = text.getBoundingClientRect();
    const start = document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom;
    return { share: (bottom - height / 6 - start) / (innerHeight - start) };
  });
  const before = await height();
  const { width } = (await sheet.boundingBox())!;
  await page.setViewportSize({ width: 1000, height: 1400 });
  await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(width * 2);
  // For the browser a line is several times as high as on a page as small as before.
  expect(await height()).toBeNear(before, 0.002);
});
