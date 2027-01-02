import { expect, pdf, readPdf, test, type Locator, type Page } from '@jackofsome/e2e';
import { expectSameLines, linesAt } from './lines.ts';

const WIDTH = 595;
const NAME = 'ישראל ישראלי';
/** Where the printed line begins for whoever reads it from the right, and where its label stands. */
const [END, LABEL] = [490, 500];

/** A Hebrew form: the label stands at the right, and the line goes on from it to the left. */
const form = () => pdf('form.pdf', [{
  text: '',
  draw: (sheet, { font }) => {
    const dots = '.'.repeat(60);
    sheet.drawText('שם:', { x: LABEL, y: 700, size: 12, font });
    sheet.drawText(dots, { x: END - font.widthOfTextAtSize(dots, 12), y: 700, size: 12, font });
  },
}]);

/** From where to where something on page 1 goes, in points. */
async function sides(page: Page, element: Locator): Promise<[left: number, right: number]> {
  const [sheet, { x, width }] = [(await page.getByRole('region').first().boundingBox())!, (await element.boundingBox())!];
  const scale = sheet.width / WIDTH;
  return [(x - sheet.x) / scale, (x + width - sheet.x) / scale];
}

test('a Hebrew text begins at the right end of the line and goes on to the left, on the screen and in the file', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  const box = page.locator('[data-draft]');
  const right = async (element: Locator) => (await sides(page, element))[1];
  await expect(async () => {
    // The lines of a form are found a moment after it is opened.
    await page.keyboard.press('Escape');
    await site.clickAt(page.getByRole('region').first(), [470, 139], WIDTH);
    await page.keyboard.type('א');
    expect(await right(box)).toBeCloseTo(END - 2, 0);
  }).toPass();
  await page.keyboard.press('Backspace');
  await page.keyboard.type(NAME);
  await expect.poll(() => right(box)).toBeCloseTo(END - 2, 0);

  // Pressed again and again, the button stays under the pointer, and the text beside its label.
  const larger = box.getByRole('button', { name: 'Larger' });
  const before = (await larger.boundingBox())!;
  for (let press = 0; press < 3; press++) await larger.click();
  expect(await larger.boundingBox()).toBeNear(before, 1);
  expect(await right(box)).toBeCloseTo(END - 2, 0);

  // Later on it gets longer, on the same side.
  await page.keyboard.press('Escape');
  const item = page.locator('[data-item]');
  const [left] = await sides(page, item);
  await item.click();
  await page.keyboard.type(' כהן');
  await page.keyboard.press('Escape');
  await expect(item).toHaveText(`${NAME} כהן`);
  const [now, end] = await sides(page, item);
  expect(now).toBeLessThan(left - 10);
  expect(end).toBeCloseTo(END - 2, 0);

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const written = (await readPdf(saved)).pages[0]!.items.filter(({ size, text }) => size === 15 && text.trim());
  expect(Math.min(...written.map(({ x }) => x))).toBeCloseTo(now, 0);
  expect(Math.max(...written.map(({ x, width }) => x + width))).toBeCloseTo(END - 2, 0);
});

test('on a line from the right a number ends where the line begins, and so does the date of today', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await form());
  const paper = page.getByRole('region').first();
  const right = async (element: Locator) => (await sides(page, element))[1];
  const box = page.locator('[data-draft]');
  await expect(async () => {
    // The lines of a form are found a moment after it is opened.
    await page.keyboard.press('Escape');
    await site.clickAt(paper, [470, 139], WIDTH);
    expect(await right(box)).toBeCloseTo(END - 2, 0);
  }).toPass();
  // All of it is beside the label from the first digit on.
  for (const digits of ['4', '8', '2913/55']) {
    await page.keyboard.type(digits);
    expect(await right(box)).toBeCloseTo(END - 2, 0);
  }
  await page.keyboard.press('Escape');
  const item = page.locator('[data-item]');
  await expect(item).toHaveText('482913/55');
  expect(await right(item)).toBeCloseTo(END - 2, 0);
  const written = (await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })))).pages[0]!.items.find(({ text }) => text === '482913/55')!;
  expect(written.x + written.width).toBeCloseTo(END - 2, 0);

  await item.focus();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Date' }).click();
  await site.clickAt(paper, [470, 139], WIDTH);
  await expect(item).toHaveText(/\d/);
  expect(await right(item)).toBeCloseTo(END - 2, 0);
});

test('a finished text that gets larger goes on to the left too, and its buttons stay under the pointer', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('empty.pdf', ['']));
  await site.clickAt(page.getByRole('region').first(), [400, 300], WIDTH);
  await page.keyboard.type(NAME);
  await page.keyboard.press('Escape');
  const item = page.locator('[data-item]');
  await item.focus();
  const larger = item.getByRole('button', { name: 'Larger' });
  const before = (await larger.boundingBox())!;
  const [left] = await sides(page, item);
  for (let press = 0; press < 4; press++) await larger.click();
  const [now, end] = await sides(page, item);
  expect(now).toBeLessThan(left - 10);
  expect(Math.abs(end - 400)).toBeLessThan(2);
  expect(await larger.boundingBox()).toBeNear(before, 1);
});

test('a text changes sides with its first letter, and its lines are in the same place in the file', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('empty.pdf', ['']));
  await site.clickAt(page.getByRole('region').first(), [400, 300], WIDTH);
  const box = page.locator('[data-draft]');
  /** Which of its sides the box has where the click was. A pixel of a phone is nearly two points. */
  const side = async () => (await sides(page, box)).map((side) => Math.abs(side - 400) < 2);
  expect(await side()).toEqual([true, false]);
  for (const [letter, isLeft] of [['ש', true], ['Backspace', false], ['a', false], ['Backspace', false]] as const) {
    if (letter === 'Backspace') await page.keyboard.press(letter);
    else await page.keyboard.type(letter);
    await expect.poll(side, letter).toEqual([!isLeft, isLeft]);
  }
  await page.keyboard.type(NAME);
  await page.keyboard.press('Enter');
  await page.keyboard.type('תל אביב, רחוב הרצל 12');
  await expectSameLines({ page, site, looks }, linesAt('Hebrew', { x: 200, y: 300, width: 203 }, 2));
});
