import { expect, pdf, readPdf, test, type Box, type Locator, type Page, type Place, type Site } from '@jackofsome/e2e';
import { expectSame, expectSameLines, linesAt, linesOnScreen, type Part } from './lines.ts';

// A text that comes to the edge of its page goes on in the next line, while it is typed as well as after it, and the file
// has the lines that were seen. How the lines are broken, and what a page does with a text that is too high for it, is in
// `packages/kit/test/textBlock.test.ts` and `test/place.test.ts`.

const [WIDTH, HEIGHT] = [595, 842];
const DOWNLOAD = { name: 'Download PDF' };
const CLAUSE = 'Наемателят плаща месечния наем от 1 250,00 лв. по банков път до пето число на текущия месец, заедно с разходите за вода, отопление и асансьор.';

const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
const draft = (page: Page) => page.getByRole('textbox', { name: 'Text' });
/** The texts on the page, in the order in which they were written. */
const texts = (page: Page) => page.locator('[data-item]');
const linesOf = async (text: Locator) => (await text.innerText()).split('\n');
/** Where a text is on the page. The page itself can move while there is a message above it. */
async function placeOf(page: Page, text: Locator): Promise<Box> {
  const [sheet, box] = [(await paper(page).boundingBox())!, (await text.boundingBox())!];
  return { ...box, x: box.x - sheet.x, y: box.y - sheet.y };
}

async function openPage(page: Page, site: Site): Promise<void> {
  // All of it is seen at once.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1500 });
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', [{ size: [WIDTH, HEIGHT] }]));
}

/** Browsers put letters on whole pixels from top to bottom. On a phone, where all of the page is seen, one is nearly two points. */
const PIXEL = 2;
interface Written { name: string; at: Place; text: string; fromRight?: boolean }
/** A text from the right goes on to the left from the middle of the page, and the others to the right. */
const linesOfOne = ({ name, at: [, y], fromRight }: Written, count: number): Part[] =>
  linesAt(name, { x: fromRight ? 1 : 285, y, width: 309 }, count);

/** Clicks at a place in points, and pastes a text there. */
async function paste(page: Page, site: Site, at: Place, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(paper(page), at, WIDTH);
  await page.keyboard.insertText(text);
}

/** Puts the text tool away, and takes the frame from what was chosen last. */
async function leave(page: Page, site: Site): Promise<void> {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Select' }).click();
  await site.clickAt(paper(page), [5, HEIGHT - 5], WIDTH);
}

test('a text has the same lines while it is written, after it, and in the file', async ({ page, site, looks }) => {
  // The fonts for all of these have twenty megabytes, and for the file they are cut down.
  test.slow();
  await openPage(page, site);
  const written: Written[] = [
    { name: 'a clause of a contract', at: [300, 50], text: `${CLAUSE}\n${CLAUSE}` },
    { name: 'next to the edge', at: [570, 240], text: CLAUSE },
    { name: 'Arabic, with numbers and a name', at: [300, 350], fromRight: true, text: 'يدفع المستأجر الإيجار الشهري وقدره 1,250.00 ليفا (Sofia) بحوالة مصرفية في أول يوم عمل من كل شهر، مع تكاليف الماء والمصعد والتدفئة.' },
    { name: 'Hindi, with signs far below the line', at: [300, 460], text: 'किरायेदार हर महीने की पहली तारीख़ को बैंक ट्रांसफ़र से 1,250.00 का किराया चुकाएगा, साथ में पानी, लिफ़्ट और हीटिंग का ख़र्च भी देगा।\nकृपा पूर्ण' },
    { name: 'Chinese', at: [300, 570], text: '承租人应于每月第一个工作日前通过银行转账支付月租金1,250.00元，并承担水费、电梯费和取暖费。（注）双方应通过协商解决一切争议。' },
  ];
  for (const { name, at, text } of written) {
    await paste(page, site, at, text);
    const viewer = paper(page).locator('..');
    expect(await viewer.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth), `How far the pages can be scrolled sideways with “${name}”`).toBe(0);
    await page.keyboard.press('Escape');
  }
  await leave(page, site);
  const counts = await texts(page).evaluateAll((all) => all.map((text) => (text as HTMLElement).innerText.split('\n').length));
  expect(Math.min(...counts)).toBeGreaterThan(2);
  // By now the fonts are there.
  const saved = await expectSameLines({ page, site, looks }, written.flatMap((text, index) => linesOfOne(text, counts[index]!)), PIXEL);

  const { items } = (await readPdf(saved)).pages[0]!;
  // Most printers leave twelve points of a sheet white along its edges.
  expect(Math.max(...items.map(({ x, width }) => x + width))).toBeLessThanOrEqual(WIDTH - 12 + 0.01);
  expect(new Set(items.map(({ size }) => Math.round(size * 100) / 100))).toEqual(new Set([12]));
  // The click tells where the text starts, on a phone to a point and a half. Only next to the edge it moves away from it, so
  // that there is room to read in.
  expect(items.find(({ text }) => text.startsWith('Наемателят'))).toBeNear({ x: 300 }, 1.5);
  expect((await linesOf(texts(page).nth(1)))[0]!.length).toBeGreaterThan(20);

  // Opened again, each of them looks as before.
  for (const [index, text] of written.entries()) {
    const lines = linesOfOne(text, counts[index]!);
    const before = await linesOnScreen(page, looks, lines, WIDTH);
    expect(before.map(({ length }) => length), `Lines of “${text.name}”`).toEqual(lines.map((_, line) => (line < counts[index]! ? 1 : 0)));
    await texts(page).nth(index).click();
    await expect(draft(page)).toBeFocused();
    expectSame(before, await linesOnScreen(page, looks, lines, WIDTH), lines, 'while it is written', PIXEL);
    await leave(page, site);
  }
});

test('a text keeps its lines when it is moved, and has others in larger letters. Undo brings back what was', async ({ page, site }) => {
  await openPage(page, site);
  await paste(page, site, [300, 100], CLAUSE);
  await page.keyboard.press('Escape');
  const text = texts(page).first();
  const [lines, place] = [await linesOf(text), await placeOf(page, text)];
  expect(lines.length).toBeGreaterThan(2);
  expect(lines.join(' ')).toBe(CLAUSE);

  await text.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await linesOf(text)).toEqual(lines);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await placeOf(page, text)).toBeNear(place);

  await text.focus();
  for (let time = 0; time < 3; time++) await page.getByRole('button', { name: 'Larger' }).click();
  // Fewer words have room in each of them. As many lines as before may still be enough.
  const larger = await linesOf(text);
  expect(larger[0]!.length).toBeLessThan(lines[0]!.length);
  expect(larger.join(' ')).toBe(CLAUSE);
  const { x, width } = await placeOf(page, text);
  expect(x + width).toBeLessThanOrEqual((await paper(page).boundingBox())!.width + 0.5);
  for (let time = 0; time < 3; time++) await page.getByRole('button', { name: 'Undo' }).click();
  expect(await linesOf(text)).toEqual(lines);
  expect(await placeOf(page, text)).toBeNear(place);
});

test('whoever writes more than there is room for on a page is told, and asked before there is a file', async ({ page, site }) => {
  await openPage(page, site);
  const message = page.getByRole('alert').filter({ hasText: 'The text on page 1 is too long to fit on it' });
  const anyway = page.getByRole('button', { name: 'Download anyway' });
  // Up to here the letters only get smaller, down to five points. A page has room for some 27,000 of those.
  await paste(page, site, [100, 100], CLAUSE.repeat(150));
  await expect(draft(page)).toBeVisible();
  await expect(message).toBeHidden();
  await page.keyboard.insertText(CLAUSE.repeat(100));
  await expect(message).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(message).toBeVisible();
  await expect(anyway).toBeHidden();

  // No file yet: a download that nobody waits for would fail the test.
  await page.getByRole('button', DOWNLOAD).click();
  await expect(anyway).toBeVisible();
  await expect(texts(page)).toBeFocused();
  const saved = await site.download(anyway);
  await expect(anyway).toBeHidden();
  const { items } = (await readPdf(saved)).pages[0]!;
  expect(items.map(({ text }) => text)).toEqual(await linesOf(texts(page)));
  expect(new Set(items.map(({ size }) => Math.round(size * 100) / 100))).toEqual(new Set([5]));
  expect(Math.max(...items.map(({ y }) => y))).toBeLessThan(HEIGHT);

  await texts(page).press('Enter');
  await draft(page).fill(CLAUSE);
  await expect(message).toBeHidden();
  await site.download(page.getByRole('button', DOWNLOAD));
});

test('everyone learns that there is no room for a text', { tag: '@accessibility' }, async ({ page, site }) => {
  await openPage(page, site);
  await paste(page, site, [100, 100], CLAUSE.repeat(250));
  await page.keyboard.press('Escape');
  await page.getByRole('button', DOWNLOAD).click();
  await expect(page.getByRole('button', { name: 'Download anyway' })).toBeVisible();
  // Scrolled down, the page has its hint under the toolbar. The text itself lies on a picture for axe, and is black on white.
  await page.evaluate(() => scrollTo(0, 0));
  await site.expectAccessible({ except: '[data-item]' });
});

test('a whole document that is pasted is there in a moment, and so is the next letter', async ({ page, site }) => {
  await openPage(page, site);
  await paste(page, site, [100, 100], 'S');
  // A quarter of a million letters, with the line ends of Windows and something else that has to be cleaned.
  const document = `${'One\tshort line\n'.repeat(3000)}${`${CLAUSE.repeat(5)}\n`.repeat(300)}`;
  /** How many milliseconds the page takes until it shows what is new. */
  const timeFor = async (action: () => Promise<unknown>): Promise<number> => {
    const start = Date.now();
    await action();
    await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn))));
    return Date.now() - start;
  };
  // The clipboard of the computer stays out of this: the page is told of a paste, and what it does not do itself is done as
  // a browser would, in one step.
  const pasteAtOnce = () => draft(page).evaluate((box: HTMLTextAreaElement, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    // Firefox leaves it out if it is handed over the usual way.
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    if (!box.dispatchEvent(event)) return;
    box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
  }, document.replaceAll('\n', '\r\n'));
  expect(await timeFor(pasteAtOnce)).toBeLessThan(3_000);
  expect(await timeFor(() => page.keyboard.insertText('!'))).toBeLessThan(3_000);
  expect(await draft(page).inputValue()).toBe(`S${document.replaceAll('\t', '    ')}!`);
  expect(await timeFor(() => page.keyboard.press('Escape'))).toBeLessThan(3_000);
});
