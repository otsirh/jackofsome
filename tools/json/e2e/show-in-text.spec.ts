import { expect, test, textFile, type Box, type Looks, type Page } from '@jackofsome/e2e';

/** Nothing else on the page has this colour. WebKit mixes white into one that is any stronger. */
const MARK = '#ff66ff';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page) => page.getByRole('button', { name: 'Show in text' });

/** From which character of the text to which the box has it marked. */
const marked = (page: Page) => input(page).evaluate((box: HTMLTextAreaElement) => [box.selectionStart, box.selectionEnd]);

/**
 * Where the mark is on the screen, or null: what is marked in the box can still be out of sight.
 * WebKit draws it a moment after the click, so this has to be asked until it is there.
 */
async function findMark(page: Page, looks: Looks): Promise<Box | null> {
  const screen = await page.screenshot({ scale: 'css', style: `textarea::selection { background: ${MARK} }` });
  return (await looks.picture({ bytes: screen })).find(MARK);
}

/** Three thousand of them, and the one in the middle has a mistake. */
const many = (item: (index: number) => string, wrong: string) => Array.from({ length: 3000 }, (_, index) => (index === 1500 ? wrong : item(index)));
const longText = ['[', ...many((index) => `  ${index},`, '  tru,'), '  0', ']'];
const longLine = ['[', `  {${many((index) => `"key${index}": ${index}`, '"key": tru').join(', ')}}`, ']'];

for (const [where, lines, says] of [
  ['far down in the text', longText, 'Line 1502, column 3'],
  ['far along a line', longLine, 'Line 2, column 23291'],
] as const) {
  test(`a mistake ${where} is marked to the letter and can be seen, also with the line ends of Windows`, async ({ page, site, looks }) => {
    await site.open('/json');
    await site.drop(textFile('data.json', lines.join('\r\n')), input(page));
    await expect(page.getByText(says)).toBeVisible();
    await button(page).click();
    // In the box every line end is one character.
    const place = lines.join('\n').indexOf('tru');
    expect(await marked(page)).toEqual([place, place + 1]);
    await expect.poll(() => findMark(page, looks)).not.toBeNull();
  });
}

test('JSON is read from left to right in Arabic too', async ({ page, site, looks }) => {
  await site.open('/json', { lang: 'ar' });
  await input(page).fill('{"اسم": tru}');
  await page.getByRole('button', { name: 'إظهار في النص' }).click();
  // The value stands to the right of its key, which starts at the left edge.
  const { x, width } = (await input(page).boundingBox())!;
  await expect.poll(async () => (await findMark(page, looks))?.x).toBeLessThan(x + width / 2);
});

test.describe('in a low window', () => {
  test.use({ viewport: { width: 1000, height: 300 } });

  test('the page is scrolled to the mark if it has to be, and otherwise stays where it is', async ({ page, site, looks }) => {
    await site.open('/json');
    await site.drop(textFile('data.json', longText.join('\n')), input(page));
    // The mark comes to the middle of the box, and that is below the window as long as the page is at its top.
    await page.evaluate(() => scrollTo(0, 0));
    await input(page).evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(0, 0));
    await button(page).click();
    await expect.poll(() => findMark(page, looks)).not.toBeNull();

    // With the box at the upper edge of the window its middle can be seen already.
    await input(page).evaluate((box: HTMLTextAreaElement) => {
      box.scrollTo(0, 0);
      box.scrollIntoView();
    });
    await button(page).click();
    await expect.poll(() => findMark(page, looks)).not.toBeNull();
  });
});

test('the button can be pressed while the page has not caught up with a text that became shorter', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill('{\n  "a": 1,\n  "b": tru\n}');
  await expect(page.getByText('Line 3, column 8')).toBeVisible();
  // Without the event that tells the page about it.
  await input(page).evaluate((box: HTMLTextAreaElement) => (box.value = '{}'));
  await button(page).click();
  expect(await marked(page)).toEqual([2, 2]);
});
