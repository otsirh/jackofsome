import { expect, test, type Locator, type Page } from '@jackofsome/e2e';

/**
 * Words that are read from the right. In this file they are written in capital letters, so that what has to be seen can be
 * written down as it is seen, from the left. SUM and DANA are Hebrew, the others Arabic, and DIGITS are the digits of Arabic.
 */
const WORDS: Record<string, string> = {
  AMOUNT: 'مبلغ', NAME: 'اسم', FULL: 'كامل', PERSON: 'محمد', CITY: 'مدينة', PAID: 'مدفوع', YEAR: 'سنة', NOTE: 'ملاحظة', LIST: 'قائمة',
  DIGITS: '١٢٫٥', SUM: 'סכום', DANA: 'דנה',
  // How the page counts in Arabic.
  KEY: 'مفتاح', KEYS: 'مفاتيح', ITEMS: 'عناصر',
};
const real = (text: string) => text.replace(/[A-Z]{3,}/g, (word) => WORDS[word]!);

/** What there is to see in an element, line by line and from the left: its letters and words by where they are on the screen. */
async function seen(element: Locator): Promise<string> {
  const lines = await element.evaluate((element) => {
    const found: { text: string; x: number; y: number }[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode as Text;
      const isMarked = Boolean(node.parentElement!.closest('mark'));
      for (const { 0: text, index } of node.data.matchAll(/[\u0590-\u08ff]+|./gu)) {
        const range = new Range();
        range.setStart(node, index);
        range.setEnd(node, index + text.length);
        const { x, y, width, height } = range.getBoundingClientRect();
        // Chrome 109 has a place on the screen for a sign that sets a direction, and nothing to see there.
        if (width > 0 && !/\p{Cf}/u.test(text)) found.push({ text: isMarked ? `«${text}»` : text, x, y: y + height / 2 });
      }
    }
    // Letters of another font are a little higher or lower, but never by half a line.
    const lines: (typeof found)[] = [];
    for (const one of found.sort((a, b) => a.y - b.y)) {
      if (one.y - (lines.at(-1)?.[0]!.y ?? -Infinity) > 8) lines.push([]);
      lines.at(-1)!.push(one);
    }
    return lines.map((line) => line.sort((a, b) => a.x - b.x).map(({ text }) => text));
  });
  const names = new Map(Object.entries(WORDS).map(([name, word]) => [word, name]));
  return lines.map((line) => line.map((text) => names.get(text) ?? text).join('')).join('\n');
}

const input = (page: Page) => page.getByRole('textbox');
const row = (page: Page, name: string) => page.getByRole('button', { name: real(name), exact: true });
/** The tree, the formatted text, the one on one line. */
const view = (page: Page, index: number) => page.locator('button[aria-pressed]').nth(index);

const SOURCE = String.raw`{
  "AMOUNT": -12.5,
  "SUM": -1.5e+10,
  "AMOUNT 2": 5,
  "NAME": "PERSON!",
  "city": "CITY 5 in Varna.",
  "NOTE": "PERSON\nCITY!",
  "PAID": true,
  "YEAR": "-DIGITS",
  "LIST": [
    null,
    "DANA?",
    {
      "FULL NAME": -1
    }
  ]
}`;
const COUNTS = { en: ['9 keys', '3 items', '1 key'], ar: ['KEYS 9', 'ITEMS 3', 'KEY 1'] };

for (const lang of ['en', 'ar'] as const) {
  test(`words that are read from the right take nothing beside them to their side, on a page in ${lang}`, async ({ page, site }) => {
    await site.open('/json', { lang });
    await input(page).fill(real(SOURCE));
    await page.getByRole('button', { expanded: false }).click();
    const [keys, items, key] = COUNTS[lang];
    // The note has two lines, and each is read from the right by itself.
    const tree = `{ } ${keys}
AMOUNT: -12.5
SUM: -1.5e+10
2 AMOUNT: 5
NAME: "!PERSON"
city: ".in Varna 5 CITY"
NOTE: PERSON"
"!CITY
PAID: true
YEAR: "-DIGITS"
LIST: [ ] ${items}
0: null
1: "?DANA"
2: { } ${key}
NAME FULL: -1`;
    const list = page.getByRole('list').first();
    expect(await seen(list)).toBe(tree);
    await site.onPaper('A4', async () => expect(await seen(list)).toBe(tree));
    await row(page, 'FULL NAME: -1').click();
    expect(await seen(page.locator('[class*="_path_"]'))).toBe('LIST[2]["NAME FULL"]');

    await view(page, 1).click();
    expect(await seen(page.locator('pre'))).toBe(String.raw`{
  "AMOUNT": -12.5,
  "SUM": -1.5e+10,
  "2 AMOUNT": 5,
  "NAME": "!PERSON",
  "city": ".in Varna 5 CITY",
  "NOTE": "!CITY\nPERSON",
  "PAID": true,
  "YEAR": "-DIGITS",
  "LIST": [
    null,
    "?DANA",
    {
      "NAME FULL": -1
    }
  ]
}`);
    await input(page).fill(real('{"AMOUNT": -12.5, "NAME": "PERSON!"}'));
    await view(page, 2).click();
    await expect.poll(() => seen(page.locator('pre'))).toBe('{"AMOUNT":-12.5,"NAME":"!PERSON"}');
  });
}

test('a mistake beside words that are read from the right is marked where it is', async ({ page, site }) => {
  await site.open('/json');
  // Of a word without quotes the first letter is marked, and it stays the first one: at the right.
  const [first, rest] = [real('AMOUNT').slice(0, 1), real('AMOUNT').slice(1)];
  for (const [text, says] of [
    ['{"AMOUNT": -12.5.5, "NAME": 1}', '{"AMOUNT": «-»12.5.5, "NAME": 1}'],
    ['{"NAME": "PERSON" -5}', '{"NAME": "PERSON" «-»5}'],
    [String.raw`["PERSON\q CITY", -1]`, String.raw`["CITY «\»qPERSON", -1]`],
    ['{AMOUNT: -12.5}', `{${rest}«${first}»: -12.5}`],
  ] as const) {
    await input(page).fill(real(text));
    await expect.poll(() => seen(page.locator('pre')), text).toBe(says);
  }
});

test('an escape in the name of a key is read from the left wherever the name stands', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(real(String.raw`{"PERSON\nCITY": -1, "PERSON\nCITY": 2}`));
  const [name, says] = [String.raw`"PERSON\nCITY"`, String.raw`"CITY\nPERSON"`];
  expect(await seen(page.getByRole('list').first())).toBe(`{ } 2 keys\n${says}: -1\n${says}: 2`);
  expect(await seen(page.getByText('Keys repeated within one object').locator('..').locator('bdi'))).toBe(says);
  await row(page, `${name}: 2`).click();
  expect(await seen(page.locator('[class*="_path_"]'))).toBe(`[${says}]`);
  await row(page, `${name}: -1`).click();
  expect(await seen(page.locator('[class*="_path_"] bdi'))).toBe(says);
});

test('what is copied is the text, without signs that set a direction', async ({ page, site }) => {
  await site.open('/json');
  const copies = await page.evaluateHandle(() => {
    const copies: string[] = [];
    navigator.clipboard.writeText = async (text) => void copies.push(text);
    return copies;
  });
  const select = (area: Locator) => area.evaluate((element) => getSelection()!.selectAllChildren(element));
  await input(page).fill(real(SOURCE));
  await row(page, 'NAME: "PERSON!"').click();
  await page.getByRole('button', { name: 'Copy path' }).click();
  await page.getByRole('button', { name: 'Copy value' }).click();
  await select(row(page, 'AMOUNT: -12.5'));
  expect(await site.selectedText()).toBe(real('AMOUNT: -12.5'));

  await view(page, 1).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await copies.jsonValue()).toEqual(['NAME', 'PERSON!', SOURCE].map(real));
  await select(page.locator('pre'));
  expect(await site.selectedText()).toBe(real(SOURCE));
});
