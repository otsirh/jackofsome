import { expect, test, type Box, type Looks, type Page } from '@jackofsome/e2e';

/** Nothing else on the page has this colour. WebKit mixes white into one that is any stronger. */
const MARK = '#ff66ff';

const input = (page: Page) => page.getByRole('textbox').first();

/** Marks a word in the box and tells where it is on the screen, once it can be seen there. */
async function find(page: Page, looks: Looks, word: string): Promise<Box> {
  await input(page).evaluate((box: HTMLTextAreaElement, word) => {
    const start = box.value.indexOf(word);
    box.setSelectionRange(start, start + word.length);
  }, word);
  const look = async () => {
    const screen = await page.screenshot({ scale: 'css', style: `textarea::selection { background: ${MARK} }` });
    return (await looks.picture({ bytes: screen })).find(MARK);
  };
  await expect.poll(look, `The word on the screen: ${word}`).not.toBeNull();
  return (await look())!;
}

/** Types something after a word and takes it away again. Every browser shows the place where somebody types, if it can. */
async function typeAfter(page: Page, word: string): Promise<void> {
  await input(page).evaluate((box: HTMLTextAreaElement, word) => {
    const end = box.value.indexOf(word) + word.length;
    box.setSelectionRange(end, end);
  }, word);
  await input(page).press('Space');
  await input(page).press('Backspace');
}

for (const [name, lang, line, end, short, side] of [
  ['an English line in the Arabic interface', 'ar', `Rent: ${'500 EUR for every month, '.repeat(12)}until the end.`, 'end.', 'Paid.', 'left'],
  ['an Arabic line in the English interface', 'en', `الإيجار: ${'خمسمئة يورو عن كل شهر، '.repeat(12)}حتى النهاية.`, 'النهاية.', 'مدفوع.', 'right'],
] as const) {
  test(`${name} can be read to its end`, async ({ page, site, looks }) => {
    await site.open('/diff', { lang });
    await input(page).fill(`${line}\n${short}`);
    await typeAfter(page, end);
    await find(page, looks, end);

    // A short line stands where it always did.
    await typeAfter(page, short);
    const { x, width } = (await input(page).boundingBox())!;
    expect((await find(page, looks, short)).x < x + width / 2 ? 'left' : 'right').toBe(side);

    // The arrow key gets from the very start of the long line to the next one.
    await input(page).evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(0, 0));
    for (let row = 0; row < 15; row++) await input(page).press('ArrowDown');
    expect(await input(page).evaluate((box: HTMLTextAreaElement) => box.selectionStart)).toBeGreaterThan(line.length);
  });
}
