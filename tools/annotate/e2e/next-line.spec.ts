import { expect, png, test, type Box, type Look, type Looks, type Page, type Place, type Site } from '@jackofsome/e2e';
import type { Lang } from '@jackofsome/kit';

// A text that comes to the edge of the picture goes on in the next line, while it is typed as well as after it, and the
// file has the lines that were seen. How they are broken is in `packages/kit/test/textBlock.test.ts` and in `test/next-line.test.ts`.

const RED = '#e0261b';
/** So small that every screen shows it as it is: each pixel is the same one in the file, and the letters have the same size. */
const [WIDTH, HEIGHT] = [340, 500];
const CLAUSE = 'Наемателят плаща месечния наем от 1 250,00 лв. по банков път до пето число на текущия месец.';

const canvas = (page: Page) => page.locator('canvas');
const draft = (page: Page) => page.locator('textarea');
const text = (page: Page) => page.locator('[data-shape]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** How high a line is in letters of the middle size, which here has 17 pixels. */
const LINE = 17 * 1.2;
/**
 * The lines of a text that starts this far from the top, each as far as the middle of its height shows it. The signs of the
 * lines above and below can reach into the rest, and a comma is below it.
 */
function linesFrom(look: Look, top: number, height = LINE): Box[] {
  const middles = Array.from({ length: Math.floor((HEIGHT - top) / height) }, (_, index) => Math.round(top + (index + 0.4) * height));
  return middles.flatMap((y) => {
    const found = look.part({ x: 0, y, width: WIDTH, height: Math.round(0.25 * height) }).find(RED, 60);
    return found ? [{ ...found, y: y + found.y }] : [];
  });
}
/** What the picture holds on the screen, without the frame around a text that is selected. */
async function drawn(page: Page, looks: Looks): Promise<Look> {
  const bytes = await canvas(page).evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
  }));
  return looks.picture({ bytes });
}

async function openPaper(page: Page, site: Site): Promise<void> {
  // All of it is seen at once.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1000 });
  await site.open('/annotate');
  await site.drop(png('paper.png', WIDTH, HEIGHT, '#ffffff'));
  await button(page, 'Text').click();
}

/** Clicks at this place, and pastes a text there. */
async function paste(page: Page, site: Site, at: Place, text: string): Promise<void> {
  await site.clickAt(canvas(page), at, WIDTH);
  await expect(draft(page)).toBeFocused();
  await page.keyboard.insertText(text);
}

/** Each line is where it was, give or take so many pixels. */
function expectSame(now: Box[], before: Box[], within: number, where: string): void {
  expect(now.length, `How many lines there are ${where}`).toBe(before.length);
  for (const [index, line] of before.entries()) expect(now[index], `Line ${index + 1} ${where}`).toBeNear(line, within);
}

for (const [name, at, words] of [
  ['a clause of a contract', [60, 60], CLAUSE],
  ['a text next to the edge', [330, 60], CLAUSE],
  ['Arabic, with numbers and a name', [60, 60], 'يدفع المستأجر الإيجار الشهري وقدره 1,250.00 ليفا (Sofia) بحوالة مصرفية في أول يوم عمل من كل شهر.'],
  ['Hindi, with signs far below the line', [60, 60], 'किरायेदार हर महीने की पहली तारीख़ को बैंक ट्रांसफ़र से किराया चुकाएगा, साथ में पानी का ख़र्च भी।\nकृपा पूर्ण'],
  ['Chinese', [60, 60], '承租人应于每月第一个工作日前通过银行转账支付月租金1,250.00元，并承担水费、电梯费和取暖费。（注）'],
] as const) {
  test(`${name} has the same lines while it is written, after it, and in the file`, async ({ page, site, looks }) => {
    await openPaper(page, site);
    await paste(page, site, [...at], words);
    // The click marks the middle of the first line.
    const top = at[1] - LINE / 2;
    // The text box lies over the picture.
    const typed = linesFrom(await looks.screen(canvas(page)), top);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'How far the page can be scrolled sideways').toBe(0);
    await page.keyboard.press('Escape');
    const placed = linesFrom(await drawn(page, looks), top);
    const saved = linesFrom(await looks.picture(await site.download(button(page, 'Download'))), top);

    expect(placed.length).toBeGreaterThan(2);
    expectSame(placed, typed, 2, 'after it is written');
    expectSame(saved, placed, 2, 'in the file');
    for (const { x, width } of saved) {
      expect(x).toBeGreaterThan(0);
      // Lines from the right start at the edge, and their first letter can touch it.
      if (!name.startsWith('Arabic')) expect(x + width).toBeLessThan(WIDTH);
    }
    // All of it is there: side by side the lines are as long as the text is in one. Of each, a space can be left out, or a
    // full stop below the middle, and the air before a bracket.
    const whole = await canvas(page).evaluate((_, text) => {
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = '600 17px "Golos Text Variable", system-ui, sans-serif';
      return text.split('\n').reduce((width, line) => width + context.measureText(line).width, 0);
    }, words);
    const seen = saved.reduce((sum, { width }) => sum + width, 0);
    expect(seen + 1.5 * 17 * saved.length).toBeGreaterThan(whole);
  });
}

test('a text keeps its lines when it is moved, and has others in larger letters. Undo brings back what was', async ({ page, site, looks }) => {
  await openPaper(page, site);
  await paste(page, site, [60, 40], CLAUSE);
  await page.keyboard.press('Escape');
  const before = await drawn(page, looks);
  const top = 40 - LINE / 2;
  const lines = linesFrom(before, top);
  expect(lines.length).toBeGreaterThan(2);

  await site.drag(canvas(page), [100, 60], [80, 260], WIDTH);
  expectSame(linesFrom(await drawn(page, looks), top + 200), lines.map((line) => ({ ...line, x: line.x - 20, y: line.y + 200 })), 1, 'after it was moved');
  await button(page, 'Undo').click();
  await text(page).focus();
  await button(page, 'Thick').click();
  // These letters are one and three quarters as large.
  const larger = linesFrom(await drawn(page, looks), top, LINE * 1.75);
  expect(larger.length).toBeGreaterThan(lines.length);
  expect(Math.max(...larger.map(({ x, width }) => x + width))).toBeLessThan(WIDTH);
  await button(page, 'Undo').click();
  expect(await drawn(page, looks)).toLookLike(before, { within: 0 });
});

const message = (page: Page) => page.getByRole('alert').filter({ hasText: 'The text is too long for the image' });

test('a text that is too high gets smaller letters, and whoever writes more than there is room for is told', async ({ page, site, looks }) => {
  await openPaper(page, site);
  await button(page, 'Thick').click();
  await paste(page, site, [40, 200], `${CLAUSE} `.repeat(2));
  await expect(button(page, 'Thick')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.insertText(`${CLAUSE} `.repeat(4));
  await expect(button(page, 'Medium')).toHaveAttribute('aria-pressed', 'true');
  await expect(message(page)).toBeHidden();
  await page.keyboard.insertText(`${CLAUSE} `.repeat(30));
  await expect(message(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(message(page)).toBeVisible();
  // There are as many lines of small letters as have room, and the last one is whole.
  const small = (LINE * 2.5) / 4;
  const count = Math.floor(HEIGHT / small);
  expect(linesFrom(await looks.picture(await site.download(button(page, 'Download'))), HEIGHT - count * small, small)).toHaveLength(count);

  await text(page).focus();
  await page.keyboard.press('Enter');
  await draft(page).fill(CLAUSE);
  await expect(message(page)).toBeHidden();
});

test('everyone learns that there is no room for a text', { tag: '@accessibility' }, async ({ page, site }) => {
  await openPaper(page, site);
  await paste(page, site, [40, 200], `${CLAUSE} `.repeat(36));
  await expect(message(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await site.expectAccessible();
});

test('a whole document that is pasted is there in a moment, and so is the next letter', async ({ page, site }) => {
  await openPaper(page, site);
  await paste(page, site, [60, 60], 'S');
  // A quarter of a million letters.
  const document = `${'One short line\n'.repeat(3000)}${`${CLAUSE.repeat(8)}\n`.repeat(300)}`;
  /** How many milliseconds the page takes until it shows what is new. */
  const timeFor = async (action: () => Promise<unknown>): Promise<number> => {
    const start = Date.now();
    await action();
    await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn))));
    return Date.now() - start;
  };
  // The clipboard of the computer stays out of this. A browser pastes a text in one step.
  const pasteAtOnce = () => draft(page).evaluate((box: HTMLTextAreaElement, text) => {
    box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
  }, document);
  expect(await timeFor(pasteAtOnce)).toBeLessThan(3_000);
  expect(await timeFor(() => page.keyboard.insertText('!'))).toBeLessThan(3_000);
  expect(await draft(page).inputValue()).toBe(`S${document}!`);
  expect(await timeFor(() => page.keyboard.press('Escape'))).toBeLessThan(3_000);
});

test('the outline of a line covers none of the signs under the line above it', async ({ page, site, looks }) => {
  await openPaper(page, site);
  await button(page, 'Thick').click();
  const redOf = async (words: string): Promise<boolean[]> => {
    await paste(page, site, [60, 60], words);
    await page.keyboard.press('Escape');
    const { width, height, pixels } = await drawn(page, looks);
    await page.keyboard.press('Delete');
    return Array.from({ length: width * height }, (_, at) => pixels[at * 4]! > 200 && pixels[at * 4 + 1]! < 80);
  };
  const [alone, above] = [await redOf('पूर्ण कृपा'), await redOf('पूर्ण कृपा\nकीं हिंदी ऐं')];
  expect(alone.filter(Boolean).length).toBeGreaterThan(500);
  expect(alone.filter((isRed, at) => isRed && !above[at]).length, 'How many pixels of it are missing').toBe(0);
});

test('the box for typing cuts nothing off, in any language', async ({ page, site, looks }) => {
  await openPaper(page, site);
  // The larger the letters, the more of them was missing.
  await button(page, 'Thick').click();
  for (const lang of ['en', 'hi', 'ar'] as Lang[]) {
    await site.chooseLanguage(lang);
    for (const words of ['कृपा पूर्ण ऊँ', 'إِلَى يُحِبُّ جٍ', 'Қуҫ Įğy ÅỄ']) {
      await paste(page, site, [60, 200], words);
      const typed = (await looks.screen(canvas(page))).find(RED, 60);
      await page.keyboard.press('Escape');
      expect((await drawn(page, looks)).find(RED, 60), `“${words}” in ${lang}, after it was typed`).toBeNear(typed!, 2);
      await page.keyboard.press('Delete');
    }
  }
});
