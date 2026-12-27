import { expect, test } from '@jackofsome/e2e';

/** What has nothing to show, and what is as empty as a space, by the lists of Unicode and not by those of the site. */
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Zl}\p{Zp}\p{Cs}\p{Noncharacter_Code_Point}\ufff9-\ufffc]/u;
const BLANK = /[\p{Zs}\t\u2800]/u;
/** Of the halves of characters, and of numbers that stand for nothing yet, there are thousands, and one is like the next. */
const ALIKE = /[\p{Cs}\p{Cn}]/u;

const CODES = Array.from({ length: 0x110000 }, (_, code) => code).filter((code) => {
  const character = String.fromCodePoint(code);
  return (UNSEEN.test(character) || BLANK.test(character)) && !'\n\r '.includes(character) && (!ALIKE.test(character) || code % 100 === 0);
});

test('whatever nobody can see has a mark that everybody can, and is called by its name', async ({ page, site }) => {
  await site.open('/diff');
  expect(CODES.length).toBeGreaterThan(400);
  // In the page itself: on the way there, half a character would become a question mark.
  await page.getByRole('textbox', { name: 'New version' }).evaluate((box: HTMLTextAreaElement, codes) => {
    const text = codes.map((code, index) => `Hello${String.fromCodePoint(code)} world ${index}`).join('\n');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  }, CODES);
  await page.getByRole('textbox', { name: 'Old version' }).fill(CODES.map((_, index) => `Hello world ${index}`).join('\n'));
  await expect(page.getByRole('status')).toHaveText(`${CODES.length} lines changed`);
  await expect(page.locator('td:has(ins)')).toHaveCount(CODES.length);

  const unseen = await page.locator('td:has(ins)').evaluateAll((cells, codes) => cells.flatMap((cell, index) => {
    const marks = [...cell.querySelectorAll('ins')];
    const number = `U+${codes[index]!.toString(16).toUpperCase().padStart(4, '0')}`;
    const note = cell.querySelector('[role=note]')?.textContent ?? '';
    const isWide = marks.every((mark) => mark.getBoundingClientRect().width > 0 && mark.getClientRects().length > 0);
    // What is only empty can be seen without a name, and a tab has no number.
    return isWide && (note.includes(number) || number === 'U+0009') ? [] : [`${number}: ${marks.map((mark) => mark.getBoundingClientRect().width).join()} "${note}"`];
  }), CODES);
  expect(unseen).toEqual([]);
});
