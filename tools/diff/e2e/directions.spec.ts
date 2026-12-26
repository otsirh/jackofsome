import { expect, test } from '@jackofsome/e2e';

const RENT = 'Rent for every month of the year. '.repeat(12);
const ARABIC_RENT = 'الإيجار عن كل شهر من السنة. '.repeat(12);

test('every line is read in its own direction and stays clear of the signs', async ({ page, site }) => {
  for (const [lang, sign] of [['en', 'left'], ['ar', 'right']] as const) {
    await site.open('/diff', { lang });
    await page.getByRole('textbox').first().fill(`${RENT}500\n${ARABIC_RENT}500`);
    await page.getByRole('textbox').last().fill(`${RENT}600\n${ARABIC_RENT}600`);
    await expect(page.getByRole('img')).toHaveCount(4);
    const cells = await page.getByRole('table').evaluate((table) => Array.from(table.querySelectorAll('[role=img]'), (sign) => {
      const cell = sign.closest('td')!;
      const { left, right } = cell.getBoundingClientRect();
      const style = getComputedStyle(cell);
      const room = { left: left + parseFloat(style.paddingLeft), right: right - parseFloat(style.paddingRight) };
      // The place of every letter. A space at the end of a row may hang over its edge.
      const letters: DOMRect[] = [];
      const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        if (sign.contains(text)) continue;
        for (const { index } of text.data.matchAll(/\S/g)) {
          const range = new Range();
          range.setStart(text, index);
          range.setEnd(text, index + 1);
          letters.push(range.getBoundingClientRect());
        }
      }
      const first = letters[0]!;
      const signs = sign.getBoundingClientRect();
      return {
        reads: cell.textContent.includes('Rent') ? 'left' : 'right',
        starts: Math.abs(first.left - room.left) < 1.5 ? 'left' : Math.abs(first.right - room.right) < 1.5 ? 'right' : 'elsewhere',
        sign: signs.right <= room.left + 0.5 ? 'left' : signs.left >= room.right - 0.5 ? 'right' : 'elsewhere',
        outside: letters.filter((letter) => letter.left < room.left - 1 || letter.right > room.right + 1).length,
      };
    }));
    expect(cells, lang).toEqual(['left', 'left', 'right', 'right'].map((side) => ({ reads: side, starts: side, sign, outside: 0 })));
  }
});

test('the two versions of a line are a tab apart when they are copied by hand', async ({ page, site }) => {
  await site.open('/diff');
  await page.getByRole('textbox').first().fill('Rent: 500\nPaid');
  await page.getByRole('textbox').last().fill('Rent: 600\nPaid');
  await page.getByRole('button', { name: 'Side by side' }).click();
  const copied = await page.getByRole('table').evaluate((table) => {
    getSelection()!.selectAllChildren(table);
    return getSelection()!.toString();
  });
  expect(copied.trim()).toBe('Rent: 500\tRent: 600\nPaid\tPaid');
});
