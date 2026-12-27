import { expect, readPdf, test, textFile, textOf, type Page } from '@jackofsome/e2e';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const text = (page: Page) => page.locator('pre');
const note = (page: Page) => page.getByText('This is only the beginning of the text. “Copy” and “Download” give you all of it.');

const people = (count: number) => Array.from({ length: count }, (_, id) => ({ id, name: 'Иван Петров', tags: ['a', 'b'], ok: true }));

/** Milliseconds from the press of a button until what comes of it is on the screen. */
const press = (page: Page, name: string) => button(page, name).evaluate(async (button: HTMLElement) => {
  const start = performance.now();
  button.click();
  await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
  return Math.round(performance.now() - start);
});

/** The same for something that is typed at the start of the text. */
const type = (page: Page, word: string) => input(page).evaluate(async (box: HTMLTextAreaElement, word) => {
  const start = performance.now();
  box.focus({ preventScroll: true });
  box.setSelectionRange(1, 1);
  document.execCommand('insertText', false, `"${word}",`);
  while (!document.querySelector('section[aria-live]')!.textContent.includes(word)) await new Promise(requestAnimationFrame);
  await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
  return Math.round(performance.now() - start);
}, word);

test('a large text does not hold the page, whatever is pressed or typed', async ({ page, site }) => {
  // It is short in the box, because a long one takes the box itself a while, and no script can change that. Laid out, the
  // brackets around it make twenty megabytes of it. On one line it has no place for a row to end, the hardest for Chromium.
  const words = Array.from({ length: 10_000 }, () => '"Ivan","Иван","Ivan","Иван","Ivan","Иван","Ivan","Иван","Ivan","Иван"').join(',\n');
  await site.open('/json');
  await site.drop(textFile('data.json', `${'['.repeat(100)}${words}${']'.repeat(100)}`), input(page));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  // The tree shows only a few rows of it, so this is what the box and reading the text take.
  const reading = await type(page, 'one');
  const times = {
    formatted: await press(page, 'Formatted'),
    typed: await type(page, 'two') - reading,
    oneLine: await press(page, 'One line'),
    typedOnOneLine: await type(page, 'three') - reading,
  };
  expect(Math.max(...Object.values(times)), JSON.stringify({ reading, ...times })).toBeLessThan(reading + 500);
});

test('a huge value in the tree does not hold the page either', async ({ page, site, browserName }) => {
  // The hardest for Safari is one that is read in both directions, and for Chromium one in letters that its font does not have.
  const value = browserName === 'webkit'
    ? 'Наемът се плаща до пето число, the rent is paid by the fifth, يدفع الإيجار قبل اليوم الخامس. '.repeat(1000)
    : 'يدفع الإيجار قبل اليوم الخامس من كل شهر. '.repeat(5000);
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify([value])), input(page));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  // The tree is what a person sees first, and it shows the whole value.
  await button(page, 'One line').click();
  const time = await press(page, 'Tree');
  expect(time).toBeLessThan(1500);
  await expect(page.getByRole('list').first()).toContainText(value);
});

test('the beginning of a long text is shown, the rest can be asked for, and Copy and Download give all of it', async ({ page, site }) => {
  const value = people(1200);
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify(value)), input(page));
  // Only Chromium lets a test look into the clipboard.
  const copies = await page.evaluateHandle(() => {
    const copies: string[] = [];
    navigator.clipboard.writeText = async (text) => void copies.push(text);
    return copies;
  });
  for (const [view, whole] of [['Formatted', JSON.stringify(value, null, 2)], ['One line', JSON.stringify(value)]] as const) {
    await button(page, view).click();
    await expect(note(page)).toBeVisible();
    const pages = [(await text(page).textContent())!];
    await button(page, 'Copy').click();
    expect(textOf(await site.download(button(page, 'Download')))).toBe(whole);
    while (await note(page).isVisible()) {
      await button(page, 'Show more').click();
      pages.push((await text(page).textContent())!);
    }
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((shown) => whole.startsWith(shown))).toEqual(pages.map(() => true));
    expect(pages.at(-1)).toBe(whole);
    expect((await copies.jsonValue()).at(-1)).toBe(whole);
  }
});

test('a long text is selected and looks as if it were in one piece', async ({ page, site }) => {
  // Longer than a piece, but not by much: in a line of more than about 10,000 letters Safari cannot measure what is all in one.
  const value = {
    people: people(400),
    tale: 'كان هناك ملك عادل يحب شعبه ويحكم بينهم بالعدل، وكان له ثلاثة أبناء. '.repeat(120),
    novel: '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。'.repeat(260),
    faces: '👨‍👩‍👧👍🏽 😀 '.repeat(600),
    // There is no place for a row to end in these.
    picture: 'iVBORw0KGgo'.repeat(800),
    names: Array.from({ length: 1000 }, () => ['Иван', 'Ivan']).flat(),
  };
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify(value)), input(page));
  await page.evaluate(() => document.fonts.ready);
  for (const [view, whole] of [['Formatted', JSON.stringify(value, null, 2)], ['One line', JSON.stringify(value)]] as const) {
    await button(page, view).click();
    while (await note(page).isVisible()) await button(page, 'Show more').click();
    await text(page).evaluate((element) => getSelection()!.selectAllChildren(element));
    // Not `toBe`, which would show both of them.
    expect((await site.selectedText()) === whole, view).toBe(true);
    const { pieces, away } = await text(page).evaluate((element) => {
      const place = (node: Node, at: number) => {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        return range.getBoundingClientRect();
      };
      /** Every piece, and where in the whole text it begins. */
      const pieces = () => {
        const found: { node: Text; from: number }[] = [];
        const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let from = 0; texts.nextNode(); from += found.at(-1)!.node.length) found.push({ node: texts.currentNode as Text, from });
        return found;
      };
      const starts = pieces().map(({ node, from }) => ({ from, place: place(node, 0) }));
      // Joins them, but the Arabic text keeps the element that it has for itself.
      for (const mark of element.querySelectorAll('wbr')) mark.remove();
      element.normalize();
      const joined = pieces();
      const away = starts.map((start) => {
        const { node, from } = joined.findLast((piece) => piece.from <= start.from)!;
        const { left, top } = place(node, start.from - from);
        return Math.hypot(left - start.place.left, top - start.place.top);
      });
      return { pieces: starts.length - joined.length, away };
    });
    expect(pieces).toBeGreaterThan(5);
    // A browser rounds the width of each piece. A new row would be 20 px away.
    expect(Math.max(...away), view).toBeLessThan(5);
  }
});

test('on paper a long text is whole', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test print');
  const words = Array.from({ length: 8000 }, (_, index) => `дума${index}`);
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify({ words: words.join(' ') })), input(page));
  for (const view of ['Formatted', 'One line']) {
    await button(page, view).click();
    await expect(note(page)).toBeVisible();
    const { pages } = await readPdf(await site.print());
    // Without spaces, as a row may end in the middle of a word.
    const text = pages.map((sheet) => sheet.text).join('').replaceAll(/\s/g, '');
    expect(text.match(/дума\d+/g), view).toEqual(words);
    expect(text, view).not.toMatch(/beginning|Show/);
    // Only on paper: the screen would be as slow as before.
    await expect(note(page)).toBeVisible();
  }
});

test('paper says if there is only the beginning of a text on it', async ({ page, site }) => {
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify(people(500))), input(page));
  await button(page, 'Formatted').click();
  // Of so short a one nothing is missing, unless the browser does not tell the page that it prints. Here it does not.
  await page.emulateMedia({ media: 'print' });
  await expect(note(page)).toBeVisible();
  await expect(button(page, 'Show more')).toBeHidden();
});

test('everyone can get at the rest of a long text', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await site.drop(textFile('data.json', JSON.stringify(people(500))), input(page));
  await button(page, 'Formatted').click();
  await expect(button(page, 'Show more')).toBeVisible();
  await site.expectAccessible();
});
