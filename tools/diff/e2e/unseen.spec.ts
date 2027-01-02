import { expect, test, type Page } from '@jackofsome/e2e';

// The old line, the new one, what is marked in it, and what is said of that below. The odd characters are given by number:
// nobody could tell them apart here either.
const LINES = [
  ['Bank account', 'B\u0430nk account', '\u0430', '\u0430 Cyrillic'],
  ['password', 'pass\u200bword', '\u200b', 'invisible character (U+200B)'],
  ['agreement', 'agree\u00adment', '\u00ad', 'invisible character (U+00AD)'],
  ['Total: 500', 'Total\u200e: 500', '\u200e', 'invisible character (U+200E)'],
  ['10 kg', '10\u00a0kg', '\u00a0', 'no-break space (U+00A0)'],
  ['return', '\treturn', '\t', 'tab'],
  ['12 pages', '\uff11\uff12 pages', '\uff11\uff12', '\uff11 \uff12 wide form'],
  ['e-mail', 'e\u2011mail', '\u2011', '\u2011 special character (U+2011)'],
] as const;

async function compareLines(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Old version' }).fill(LINES.map(([old]) => old).join('\n'));
  await page.getByRole('textbox', { name: 'New version' }).fill(LINES.map(([, changed]) => changed).join('\n'));
  await expect(page.getByRole('status')).toHaveText('8 lines changed');
}

/** Without the marks that set codes and letters apart from the words around them. */
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, '');

test('a difference that nobody can see is shown, and it says what it is', async ({ page, site }) => {
  await site.open('/diff');
  await compareLines(page);

  const marks = page.locator('ins');
  expect(await marks.evaluateAll((marks) => marks.map((mark) => mark.textContent))).toEqual(LINES.map(([, , marked]) => marked));
  // However narrow the character is, there is room for a frame around it.
  const frames = await marks.evaluateAll((marks) => marks.map((mark) => ({ width: mark.getBoundingClientRect().width, frame: getComputedStyle(mark).outlineStyle })));
  for (const { width, frame } of frames) expect([width >= 4, frame]).toEqual([true, 'solid']);

  // It stands in the cell of the line, without a mouse, and this is what a screen reader says there.
  const notes = await page.locator('td:has(ins)').getByRole('note').all();
  const said = await Promise.all(notes.map((note) => note.ariaSnapshot()));
  expect(said.map(plain)).toEqual(LINES.map(([, , , name]) => `- note: ${name}`));
});

test('of more than twelve in a line twelve are named, and three dots stand for the rest', async ({ page, site }) => {
  // Thirteen kinds of spaces, each in the place of an ordinary one.
  const codes = [0xa0, 0x1680, ...Array.from({ length: 11 }, (_, index) => 0x2000 + index)];
  const line = (between: number[]) => `${between.map((code, index) => `word${index}${String.fromCodePoint(code)}`).join('')}end`;
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill(line(codes.map(() => 0x20)));
  await page.getByRole('textbox', { name: 'New version' }).fill(line(codes));
  const note = page.locator('td:has(ins)').getByRole('note');
  await expect(note).toHaveText(/…$/);
  const named = (await note.textContent())!.match(/U\+[\dA-F]+/g);
  expect(named).toEqual(codes.slice(0, 12).map((code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`));
});

test('everyone can read what it is', { tag: '@accessibility' }, async ({ page, site }, { project }) => {
  await site.open('/diff');
  await compareLines(page);
  // As in `diff.spec.ts`. This was looked at, too: nothing lies on the names.
  const undecided = project.name === 'chrome109' ? /^ar, .*\[dir="ltr"\] > span\[translate="no"\]\. .* partially overlaps other elements$/ : undefined;
  await site.expectAccessible({ undecided });
});

test('what is said below a line stands where the line begins, whatever the language of the two', async ({ page, site }) => {
  for (const lang of ['en', 'ar'] as const) {
    await site.open('/diff', { lang });
    await page.getByRole('textbox').first().fill('Bank account\nالحساب في البنك');
    await page.getByRole('textbox').last().fill('B\u0430nk account\nالحساب في\u00a0البنك');
    await expect(page.getByRole('note')).toHaveCount(3);
    const places = await page.locator('td:has(ins)').evaluateAll((cells) => cells.map((cell) => {
      const box = (node: Node) => {
        const range = new Range();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      };
      const note = cell.querySelector('[role=note]')!;
      const [said, line] = [box(note), box(cell.querySelector('ins')!.parentElement!.firstChild!)];
      return { left: Math.round(Math.abs(said.left - line.left)) < 8, right: Math.round(Math.abs(said.right - line.right)) < 8, below: said.top >= line.bottom - 1 };
    }));
    expect(places, lang).toEqual([{ left: true, right: false, below: true }, { left: false, right: true, below: true }]);
  }
});

test('what is said below a line is not copied with it', async ({ page, site }) => {
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('password\nBank');
  await page.getByRole('textbox', { name: 'New version' }).fill('pass\u200bword\nB\u0430nk');
  await page.getByRole('button', { name: 'Side by side' }).click();
  await expect(page.getByRole('note')).toHaveText([/invisible/, /Latin/, /Cyrillic/]);
  await page.getByRole('table').evaluate((table) => getSelection()!.selectAllChildren(table));
  expect((await site.selectedText()).trim()).toBe('password\tpass\u200bword\nBank\tB\u0430nk');
});

test('on paper and in high contrast no line goes through a space, where it would look like a minus', async ({ page, site, browserName }) => {
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('Total: 500\nTax:\u00a020\nBank\n12 months');
  await page.getByRole('textbox', { name: 'New version' }).fill('Total:\u00a0500\nTax: 20\nB\u0430nk\n18 months');
  await page.getByRole('button', { name: 'Side by side' }).click();
  await expect(page.locator('del, ins')).toHaveCount(8);
  const expectFrames = async () => {
    const looks = await page.locator('del, ins').evaluateAll((marks) => marks.map((mark) => {
      const { textDecorationLine, outlineStyle } = getComputedStyle(mark);
      return [mark.textContent, textDecorationLine, outlineStyle !== 'none'];
    }));
    expect(looks).toEqual([
      [' ', 'none', true], ['\u00a0', 'none', true],
      ['\u00a0', 'none', true], [' ', 'none', true],
      ['a', 'line-through', true], ['\u0430', 'underline', true],
      ['12', 'line-through', false], ['18', 'underline', false],
    ]);
  };
  await site.onPaper('A4', expectFrames);
  // Safari has no forced colors.
  if (browserName === 'webkit') return;
  await page.emulateMedia({ forcedColors: 'active' });
  await expectFrames();
});

test('letters that only a program can tell apart are not marked, but they are mentioned', async ({ page, site }) => {
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('Cafe\u0301\nRent: 500\nМои\u0306\nΚ\u1f71ποιος');
  // In the last line it is one character in both: Unicode has the letter twice.
  await page.getByRole('textbox', { name: 'New version' }).fill('Café\nRent: 500\nМой\nΚ\u03acποιος');
  const status = page.getByRole('status');
  await expect(status).toContainText('No differences to show.');
  expect(plain((await status.textContent())!)).toContain('such as “é”, are stored differently in the two versions (lines in the new version: 1, 3–4)');
  // Beside a real difference it is said as well.
  await page.getByRole('textbox', { name: 'New version' }).fill('Café\nRent: 600\nМой\nΚ\u03acποιος');
  await expect(status).toContainText('1 line changed');
  await expect(status).toContainText('such as “');
  await expect(page.locator('ins')).toHaveText(['600']);
});
