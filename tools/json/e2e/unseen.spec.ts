import { expect, test, textFile, type Page } from '@jackofsome/e2e';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const result = (page: Page) => page.locator('section[aria-live]');
const ordinary = (page: Page) => page.getByRole('button', { name: 'Replace with ordinary spaces' });
/** Whether the site wants the browser to ask before the tab is closed. */
const isAsked = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

/** Without the marks that set a code apart from the words around it. */
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, '');

test('spaces of another kind are named and can be seen, and one press puts all of them right, and Undo takes it back', async ({ page, site, isMobile }) => {
  await site.open('/json');
  // As it comes from a web page or from Word. In a text between quotes there is one too, and that has to stay.
  const text = '{\n\u00a0\u00a0"name":\u00a0"<b>Ivan\u00a0Ivanov</b> &amp; Co",\u200b\n\u00a0\u00a0"list":\u00a0[1,\ufeff2]\u00a0\n}\n';
  // From a file, because WebKit under Playwright takes typing and all that follows it for one step.
  await site.drop(textFile('data.json', text), input(page));
  await expect(result(page).locator('.error')).toHaveText(/another character: no-break space/);
  await expect(result(page)).toContainText('Line 2, column 1');
  expect((await result(page).locator('mark').boundingBox())!.width).toBeGreaterThan(5);

  await ordinary(page).click();
  const right = '{\n  "name": "<b>Ivan\u00a0Ivanov</b> &amp; Co", \n  "list": [1, 2] \n}\n';
  await expect(input(page)).toHaveValue(right);
  await expect(result(page)).toContainText('Valid JSON');
  expect(await isAsked(page), 'with a text that is in no file').toBe(true);
  if (isMobile) await input(page).tap();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(input(page)).toHaveValue(text);
  await expect(ordinary(page)).toBeVisible();
  expect(await isAsked(page), 'with the text of the file again').toBe(false);
});

test('what nobody can see in a value has its code beside it, and is copied as it is', async ({ page, site }) => {
  await site.open('/json');
  const values = { vat: 'BG\u200b123', file: 'invoice\u202efdp.exe', name: 'Ivan\u00a0Ivanov', words: 'می\u200cخواهم 👨\u200d👩\u200d👧' };
  await site.drop(textFile('data.json', JSON.stringify(values)), input(page));
  const row = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}:`) });
  // The codes are read out with the text.
  await expect(row('vat')).toHaveAccessibleName(String.raw`vat: "BG\u200b123"`);
  await expect(row('file')).toHaveAccessibleName(new RegExp(String.raw`^file: "invoice.?\\u202efdp\.exe"$`, 'u'));
  // Where everything can be seen, nothing is added.
  await expect(page.locator('[data-code]')).toHaveCount(2);
  await row('vat').selectText();
  expect(await site.selectedText()).toBe(`vat: "${values.vat}"`);
  await site.expectAccessible();
});

test('everyone can read what is there, and put it right', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill('{\u00a0"a": 1}');
  await expect(ordinary(page)).toBeVisible();
  await site.expectAccessible();
});

test('on a narrow screen the place in the line can be seen too, wherever it is', async ({ page, site }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await site.open('/json');
  // More letters than fit side by side, and the space comes to stand at every place of a row, also the last.
  for (let before = 24; before <= 60; before += 1) {
    await input(page).fill(`["${'x'.repeat(before)}",\u00a0"${'y'.repeat(50)}"]`);
    await expect(result(page)).toContainText(`Line 1, column ${before + 5}`);
    const row = (await result(page).locator('pre').boundingBox())!;
    const mark = (await result(page).locator('mark').boundingBox())!;
    expect(mark.width, `after ${before} letters`).toBeGreaterThan(5);
    expect(mark.x, `after ${before} letters`).toBeGreaterThanOrEqual(row.x);
    expect(mark.x + mark.width, `after ${before} letters`).toBeLessThanOrEqual(row.x + row.width);
  }
});

test('after the press one sees what one was looking at, and on a phone no keyboard comes up over it', async ({ page, site, isMobile }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await site.open('/json');
  const lines = Array.from({ length: 200 }, (_, index) => `\u00a0"key ${index}":\u00a01`);
  await site.drop(textFile('data.json', `{\n${lines.join(',\n')}\n}`), input(page));
  await expect(ordinary(page)).toBeVisible();
  // The box is scrolled to its middle, and the page down to the button.
  await input(page).evaluate((box) => box.scrollTo(0, 1500));
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const places = () => page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return { page: Math.round(scrollY), box: Math.round(document.querySelector('textarea')!.scrollTop) };
  });
  const before = await places();
  expect(before.page).toBeGreaterThan(100);
  expect(before.box).toBe(1500);

  await (isMobile ? ordinary(page).tap() : ordinary(page).click());
  await expect(result(page)).toContainText('Valid JSON');
  expect(await places()).toEqual(before);
  // Where the cursor is, Undo works at once. But as long as it is in the box, a phone shows its keyboard.
  if (isMobile) await expect(input(page)).not.toBeFocused();
  else await expect(input(page)).toBeFocused();
});

test('Enter on a button that leads into the text writes nothing there, pressed twice or held down', async ({ page, site }) => {
  // The clock of the page stands still, so that on a slow computer the second press is a quick one too.
  await page.clock.install();
  await site.open('/json');
  await page.clock.pauseAt(Date.now() + 60_000);
  for (const [name, text, after] of [
    ['Replace with ordinary spaces', '{\u00a0"a": 1}', '{ "a": 1}'],
    ['Show in text', "{'a': 1}", "{'a': 1}"],
  ] as const) {
    for (const how of ['twice', 'held down']) {
      await input(page).fill(text);
      const button = page.getByRole('button', { name });
      await button.focus();
      await page.keyboard.down('Enter');
      if (how === 'twice') await page.keyboard.up('Enter');
      await expect(input(page)).toBeFocused();
      // Down once more without having gone up: this is how a key repeats itself.
      for (let more = 0; more < 3; more++) await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await expect(input(page), `${name}, ${how}`).toHaveValue(after);
      await page.clock.runFor(600);
      await page.keyboard.press('Enter');
      await expect(input(page), `${name}, ${how}, and once more on purpose`).toHaveValue(/\n/);
    }
  }
});

test('in a long text the spaces are put right without a wait', async ({ page, site }) => {
  await site.open('/json');
  const lines = Array.from({ length: 20_000 }, (_, index) => `\u00a0\u00a0"key ${index}":\u00a0"value\u00a0${index}"`);
  await site.drop(textFile('data.json', `{\n${lines.join(',\n')}\n}`), input(page));
  await expect(ordinary(page)).toBeVisible();
  const took = await ordinary(page).evaluate((button: HTMLElement) => {
    const start = performance.now();
    button.click();
    return performance.now() - start;
  });
  await expect(result(page)).toContainText('Valid JSON');
  // Taken line by line, it would be minutes, and four seconds in Safari if the start of the text stayed where it was.
  expect(took).toBeLessThan(3000);
  expect(await input(page).inputValue()).toBe(`{\n${lines.map((line) => line.replace('\u00a0\u00a0', '  ').replace(':\u00a0', ': ')).join(',\n')}\n}`);
});

test('what only looks right is pointed at, and it is said what it is', async ({ page, site }) => {
  await site.open('/json');
  for (const [text, found, place, says] of [
    ['{"a": tru\u0435}', '\u0435', 'Line 1, column 10', '“\u0435” looks like “e”, but it is another character: Cyrillic. JSON needs “e” here.'],
    ['{"a"\uff1a 1}', '\uff1a', 'Line 1, column 5', '“\uff1a” looks like “:”, but it is another character: wide form. JSON needs “:” here.'],
    ['[1\u3001 2]', '\u3001', 'Line 1, column 3', '“\u3001” looks like “,”, but it is another character: special character (U+3001). JSON needs “,” here.'],
  ] as const) {
    await input(page).fill(text);
    await expect(result(page).locator('mark')).toHaveText(found);
    await expect(result(page)).toContainText(place);
    expect(plain((await result(page).locator('.error').textContent())!)).toBe(says);
    await expect(ordinary(page)).toHaveCount(0);
  }
});

test('an invisible character inside a word can be found and deleted', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill('[tr\u200bue]');
  await expect(result(page)).toContainText('This character does not belong here');
  expect((await result(page).locator('mark').boundingBox())!.width).toBeGreaterThan(5);
  // A space in its place would be a mistake too.
  await expect(ordinary(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show in text' }).click();
  await page.keyboard.press('Delete');
  await expect(input(page)).toHaveValue('[true]');
  await expect(result(page)).toContainText('Valid JSON');
});
