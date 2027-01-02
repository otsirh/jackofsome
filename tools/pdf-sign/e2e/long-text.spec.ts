import { expect, rawPdf, readPdf, test, type Box, type Page, type Site } from '@jackofsome/e2e';
import { expectSameLines } from './lines.ts';

// What a person types into a form stands in the file as they have seen it: in the same size, in the same lines and in the
// same place. A text that is too long for its field gets smaller letters, and if that is not enough, the person is told.

const RENT = 'The tenant pays the rent by bank transfer on the first working day of every month, with the costs for water and the lift.';
const DOWNLOAD = { name: 'Download PDF' };

interface Field {
  name: string;
  /** From the top left corner of the page, in points. */
  box: Box;
  /** The size that the form asks for, or 0. */
  size?: number;
  lines?: boolean;
  /** 0 for the left, 1 for the middle, 2 for the right. */
  align?: number;
}

const [WIDTH, HEIGHT] = [400, 340];

/**
 * How much higher or lower a line may be on a screen with large pixels, in points. The end of a thin letter can be pale in
 * one of them, and browsers put lines on whole ones. On the narrow screen further down it is looked at more closely.
 */
const LARGE_PIXELS = 1.5;

async function openForm(page: Page, site: Site, fields: Field[]): Promise<void> {
  // The whole page is seen at once, and nothing lies over it.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1300 });
  const refs = fields.map((_, index) => `${5 + index} 0 R`).join(' ');
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${refs}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Annots [${refs}] >>`,
    4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...Object.fromEntries(fields.map(({ name, box: { x, y, width, height }, size = 0, lines = false, align = 0 }, index) => [5 + index, `<<
      /Type /Annot /Subtype /Widget /P 3 0 R /F 4 /FT /Tx /T (${name}) /Rect [${x} ${HEIGHT - y - height} ${x + width} ${HEIGHT - y}]
      /DA (/Helv ${size} Tf 0 g) /Ff ${lines ? 1 << 12 : 0} /Q ${align} >>`])),
  }));
}

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

async function fillIn(page: Page, site: Site, fields: (Field & { text: string })[]): Promise<void> {
  await openForm(page, site, fields);
  for (const { name, text } of fields) await field(page, name).fill(text);
  await field(page, fields[0]!.name).blur();
}

test('a text has the same lines in the same place on the screen and in the file', async ({ page, site, looks }) => {
  const fields: (Field & { text: string })[] = [
    { name: 'short', box: { x: 20, y: 10, width: 170, height: 20 }, size: 12, text: 'Sofia' },
    { name: 'one line, 12 points', box: { x: 20, y: 40, width: 170, height: 20 }, size: 12, text: RENT.slice(0, 48) },
    { name: 'one line, any size', box: { x: 20, y: 70, width: 170, height: 20 }, text: RENT.slice(0, 56) },
    { name: 'lines, 12 points', box: { x: 20, y: 100, width: 170, height: 62 }, size: 12, lines: true, text: RENT },
    { name: 'lines, any size', box: { x: 20, y: 172, width: 170, height: 62 }, lines: true, text: RENT + RENT },
    { name: 'lines that have room', box: { x: 20, y: 244, width: 170, height: 62 }, lines: true, text: 'To the owner\nby bank transfer' },
    { name: 'a long number', box: { x: 210, y: 10, width: 100, height: 80 }, size: 12, lines: true, text: 'to BG80BNBG96611020345678BG and then on until the end' },
    { name: 'Arabic, up to the last line', box: { x: 320, y: 10, width: 70, height: 66 }, size: 11, lines: true, align: 2, text: 'يدفع المستأجر الإيجار بحوالة مصرفية في أول يوم عمل من كل شهر' },
    { name: 'in the middle', box: { x: 210, y: 100, width: 170, height: 62 }, size: 12, lines: true, align: 1, text: RENT },
    { name: 'on the right', box: { x: 210, y: 172, width: 170, height: 62 }, size: 12, lines: true, align: 2, text: RENT },
    { name: 'one line on the right', box: { x: 210, y: 244, width: 170, height: 20 }, size: 12, align: 2, text: 'by bank transfer' },
    // Firefox ends no line inside of such a number, and the others do. A comma would be read as two lines where a pale row of
    // pixels lies between its point and its tail, and nothing else hangs below the line.
    { name: 'numbers with hyphens', box: { x: 210, y: 274, width: 170, height: 56 }, size: 10, lines: true, text: 'Pay to BG80-BNBG-9661-1020-3456-78 until 2026-12-31 or call +359-888-123-456' },
  ];
  await fillIn(page, site, fields);
  await expectSameLines({ page, site, looks }, fields, LARGE_PIXELS);
});

test('a word that only just has room on its line stays there, and one that only just has none does not come up', async ({ page, site, looks }) => {
  // Nothing in them hangs below its line, where small letters would touch those of the next one, and nothing stands alone above
  // the rest, as the dot of an i would.
  const text = 'The tenant sent the rent to the bank there and then';
  // How wide the first three to seven words are in the file, at a size of 1. Browsers round the widths of letters, each in its own way.
  const widths = [6.94922, 8.61719, 10.61816, 11.72998, 13.39795];
  const fields = [{ more: 0.02, sizes: [6, 9, 14, 11, 9] }, { more: -0.02, sizes: [8, 10, 13, 11, 7] }].flatMap(({ more, sizes }, column) =>
    sizes.map((size, row) => ({
      name: `${row + 3} words at ${size} points, and ${more}`,
      box: { x: 10 + 195 * column, y: 10 + 65 * row, width: widths[row]! * size + 6 + more, height: 56 },
      size, lines: true, align: row % 3, text,
    })));
  await fillIn(page, site, fields);
  await expectSameLines({ page, site, looks }, fields, LARGE_PIXELS);
});

test('signs of Chinese are as wide next to each other as they are in the file', async ({ page, site, looks }) => {
  // The font has ten megabytes, and for the file it is cut down to these signs. On a busy computer that takes a while.
  test.slow();
  const text = '（株）「東京」、「大阪」。（注）';
  const fields = [
    { name: 'a line that is too long', box: { x: 20, y: 20, width: 150, height: 20 }, size: 10, text },
    { name: 'lines', box: { x: 210, y: 20, width: 100, height: 62 }, size: 10, lines: true, text: text + text },
  ];
  await fillIn(page, site, fields);
  const layer = page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]');
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(layer, [30, 200], WIDTH);
  await page.keyboard.insertText(text);
  // Escape ends the writing. A click beside it takes away the frame of what is chosen.
  await page.keyboard.press('Escape');
  await site.clickAt(layer, [200, 320], WIDTH);
  await expectSameLines({ page, site, looks }, [...fields, { name: 'a text on the page', box: { x: 20, y: 180, width: 300, height: 40 } }]);
});

test.describe('on a narrow screen, where a point of the page is less than a pixel', () => {
  // With four of its own for each pixel it shows exactly where a letter begins and ends.
  test.use({ viewport: { width: 400, height: 1300 }, deviceScaleFactor: 4 });
  test('the lines are at the same height as in the file as well', async ({ page, site, looks }) => {
    const fields = [
      { name: 'one line', box: { x: 20, y: 10, width: 170, height: 20 }, size: 12, text: 'by bank transfer' },
      ...[7, 8, 10, 12, 20].map((size, index) => ({ name: `${size} points`, box: { x: index % 2 ? 210 : 20, y: 40 + 100 * Math.floor(index / 2), width: 170, height: 90 }, size, lines: true, text: 'To the owner\nby bank transfer\nevery month' })),
      // Which ones the browser puts a pixel or two too high depends on the size, and on the height of the field.
      ...[{ size: 7, y: 10, height: 20 }, { size: 11, y: 10, height: 20 }, { size: 9, y: 240, height: 20 }, { size: 14, y: 240, height: 20 }, { size: 6, y: 270, height: 10 }, { size: 14, y: 270, height: 18 }].map(
        ({ size, y, height }, index) => ({ name: `one line of ${height} with ${size} points`, box: { x: index % 2 ? 300 : 210, y, width: 80, height }, size, text: 'Exit HE' }),
      ),
    ];
    await fillIn(page, site, fields);
    const layer = page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]');
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await site.clickAt(layer, [215, 310], WIDTH);
    await page.keyboard.insertText('Exit HE');
    await page.keyboard.press('Escape');
    await site.clickAt(layer, [390, 335], WIDTH);
    await expectSameLines({ page, site, looks }, [...fields, { name: 'a text on the page', box: { x: 210, y: 295, width: 100, height: 40 } }]);
  });
});

test('a text has the same lines on older iPhones too, which leave three pixels empty on each side of them', async ({ page, site, looks }) => {
  // No browser here does that. A frame that cannot be seen takes as much room.
  await page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('textarea { border: solid transparent !important; border-width: 0 3px !important }');
    document.adoptedStyleSheets.push(sheet);
  });
  const fields = [
    { name: 'on the left', box: { x: 20, y: 20, width: 170, height: 62 }, size: 12, lines: true, text: RENT },
    { name: 'on the right', box: { x: 210, y: 20, width: 170, height: 62 }, size: 12, lines: true, align: 2, text: RENT },
  ];
  await fillIn(page, site, fields);
  await expectSameLines({ page, site, looks }, fields);
});

test('letters get smaller when a text has no room, and larger again when it has', async ({ page, site }, { project }) => {
  await openForm(page, site, [
    { name: 'line', box: { x: 20, y: 20, width: 170, height: 20 }, size: 12 },
    { name: 'lines', box: { x: 20, y: 60, width: 170, height: 62 }, size: 12, lines: true },
  ]);
  const sheet = (await page.getByRole('region', { name: 'Page 1', exact: true }).boundingBox())!;
  /** In points, as in the file. */
  const sizeIn = (name: string) => field(page, name).evaluate((element, scale) => Math.round((parseFloat(getComputedStyle(element).fontSize) / scale) * 100) / 100, sheet.width / WIDTH);
  for (const name of ['line', 'lines']) {
    await field(page, name).pressSequentially('To the owner');
    expect(await sizeIn(name)).toBe(12);
    await field(page, name).fill(RENT.slice(0, name === 'line' ? 40 : 119));
    const smaller = await sizeIn(name);
    expect(smaller).toBeLessThan(12);
    expect(smaller).toBeGreaterThan(5);
    // All of it is seen: nothing is left to scroll to.
    const unseen = await field(page, name).evaluate((element) => Math.max(element.scrollWidth - element.clientWidth, element.scrollHeight - element.clientHeight));
    // Of a box that is 283.3 wide, Chrome 109 says 284 inside and 283 outside, and scrolls nowhere.
    expect(unseen).toBeLessThanOrEqual(project.name === 'chrome109' ? 1 : 0);
    await field(page, name).fill('To the owner');
    expect(await sizeIn(name)).toBe(12);
  }
});

test('whoever types more than a field has room for is told, there and before the file is made', async ({ page, site }) => {
  await openForm(page, site, [
    { name: 'address', box: { x: 20, y: 20, width: 120, height: 20 }, size: 12 },
    { name: 'remarks', box: { x: 20, y: 240, width: 120, height: 30 }, lines: true },
  ]);
  const note = page.getByText('This text is too long for the field');
  const question = page.getByRole('alert').filter({ hasText: 'is too long, and its end would not be seen in the file' });
  await field(page, 'remarks').fill(RENT + RENT);
  await expect(note).toBeVisible();
  await expect(field(page, 'remarks')).toHaveAccessibleDescription(/^This text is too long for the field/);
  await field(page, 'address').fill(RENT);
  await expect(note).toHaveCount(2);

  // No file yet: a download that nobody waits for would fail the test.
  await page.getByRole('button', DOWNLOAD).click();
  await expect(question).toContainText('The text in these fields is too long, and its end would not be seen in the file: address (Page 1), remarks (Page 1).');
  await expect(field(page, 'address')).toBeFocused();
  await site.expectAccessible();

  // Whoever wants the file as it is gets it, and what was typed is in it as the value of the field.
  const saved = await site.download(question.getByRole('button', { name: 'Download anyway' }));
  await expect(question).toBeHidden();
  expect((await readPdf(saved)).pages[0]!.annotations.map(({ field, value }) => [field, value])).toEqual([['address', RENT], ['remarks', RENT + RENT]]);

  await page.getByRole('button', DOWNLOAD).click();
  await expect(question).toBeVisible();
  await field(page, 'address').fill('Sofia');
  await expect(question).toContainText('The text in this field is too long, and its end would not be seen in the file: remarks (Page 1).');
  await field(page, 'remarks').fill('None');
  await expect(note).toHaveCount(0);
  await expect(question).toBeHidden();
  await site.download(page.getByRole('button', DOWNLOAD));
});

test('Enter that is still held down when the tool goes to the field adds no empty lines there', async ({ page, site }) => {
  await openForm(page, site, [{ name: 'remarks', box: { x: 20, y: 20, width: 120, height: 30 }, lines: true }]);
  await field(page, 'remarks').fill(RENT + RENT);
  await page.getByRole('button', DOWNLOAD).focus();
  await page.keyboard.down('Enter');
  await expect(field(page, 'remarks')).toBeFocused();
  // With no fresh press in between, as a finger that rests on the key does it.
  for (let time = 0; time < 5; time++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(field(page, 'remarks')).toHaveValue(RENT + RENT);
  // The next press is for the field.
  await page.keyboard.press('Enter');
  await expect(field(page, 'remarks')).toHaveValue(/\n/);
});
