import { expect, test, textFile, type Page } from '@jackofsome/e2e';

const box = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const note = (page: Page) => page.locator('.notice').filter({ hasText: 'This text is too large to edit here' });

const ITEM = '{"id":#,"name":"Иван Петров","took":12,"done":true,"tags":["a","b"]},';
const COUNT = 430_000;

/**
 * Opens a large file, which is made in the page, so that only the tool can hold it. Says when the page stood still until it had
 * read all of the text, and for how long: each time as milliseconds since the file was given, and milliseconds without an answer.
 */
const openLarge = (page: Page, end: string, says: string) => page.evaluate(async ({ item, count, end, says }) => {
  const data = new DataTransfer();
  data.items.add(new File(['[', Array.from({ length: count }, (_, index) => item.replace('#', String(index))).join(''), end, ']'], 'takeout.json'));
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  await new Promise((rested) => setTimeout(rested, 500));
  input.files = data.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const began = performance.now();
  const holds: [number, number][] = [];
  const turn = async () => {
    const before = performance.now();
    await new Promise((next) => setTimeout(next, 10));
    const took = performance.now() - before;
    if (took > 100) holds.push([Math.round(before - began), Math.round(took)]);
  };
  while (!document.querySelector('section[aria-live]')!.textContent.includes(says)) await turn();
  for (let more = 0; more < 20; more++) await turn();
  return holds;
}, { item: ITEM, count: COUNT, end, says });

const expectShort = (holds: [number, number][]) =>
  expect(Math.max(0, ...holds.map(([, took]) => took)), JSON.stringify(holds)).toBeLessThan(1000);

test('a JSON of 30 MB on one line does not hold the page, and everything but the box has all of it', async ({ page, site }) => {
  await site.open('/json');
  expectShort(await openLarge(page, 'null', 'Valid JSON'));
  await expect(note(page)).toContainText(/\(.?takeout\.json.?, 3\d(\.\d)? MB\)/);
  await expect(box(page)).toHaveJSProperty('readOnly', true);
  expect((await box(page).inputValue()).length).toBeLessThanOrEqual(100_000);
  await expect(page.getByRole('list').first()).toContainText('430001 items');
  // Whoever presses twice gets one file, though the second press comes while it is still being made.
  await site.download(() => button(page, 'Download').dblclick());
  await button(page, 'One line').click();
  const { bytes } = await site.download(button(page, 'Download'));
  const text = new TextDecoder().decode(bytes);
  expect([text.slice(0, 40), text.slice(-7)]).toEqual([`[${ITEM.replace('#', '0')}`.slice(0, 40), '},null]'.slice(-7)]);
  expect(text.match(/"id":/g)!.length).toBe(COUNT);
  // The next text has a box like any other.
  await button(page, 'Clear').click();
  await box(page).fill('[1]');
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await expect(note(page)).toBeHidden();
});

test('a mistake at the end of a large text is shown in the box', async ({ page, site }) => {
  await site.open('/json');
  expectShort(await openLarge(page, 'tru', 'cannot be here'));
  await button(page, 'Show in text').click();
  const marked = () => box(page).evaluate((box: HTMLTextAreaElement) => box.value.slice(box.selectionStart - 2, box.selectionEnd + 3));
  await expect.poll(marked).toBe('},tru]');
});

test('a large text that is pasted comes like a file, and what was typed can be brought back', async ({ page, site }) => {
  await site.open('/json');
  await box(page).fill('["typed"]');
  await box(page).selectText();
  await site.paste([], { text: `[${'"pasted",'.repeat(400_000)}1]`, target: box(page) });
  await expect(note(page)).toBeVisible();
  await expect(page.getByText('Valid JSON')).toBeVisible();
  expect((await box(page).inputValue()).length).toBeLessThanOrEqual(100_000);
  await button(page, 'Bring it back').click();
  await expect(box(page)).toHaveValue('["typed"]');
  await expect(box(page)).toHaveJSProperty('readOnly', false);
});

test('a document that is kept as text in a JSON does not fill the tree', async ({ page, site }) => {
  await site.open('/json');
  await site.drop(textFile('scan.json', JSON.stringify({ name: 'scan.pdf', bytes: 'JVBERi0xLjcK'.repeat(150_000) })), box(page));
  await expect(page.getByText('Valid JSON')).toBeVisible();
  const row = page.getByRole('button', { name: /^bytes: / });
  expect((await row.textContent())!.length).toBeLessThan(260_000);
  await expect(row).toContainText('…');
});

test('a text that became large under somebody\'s hands stays in the box, and a large one gives way to the next', async ({ page, site }) => {
  await site.open('/json');
  // Just as much as the box still takes, which on a phone is half.
  const limit = await page.evaluate(() => (matchMedia('(pointer: coarse)').matches ? 1_500_000 : 3_000_000));
  const text = `[\n${'"some text",\n'.repeat(Math.floor(limit / 13) - 1)}`;
  await site.drop(textFile('notes.json', text.padEnd(limit - 2, ' ')), box(page));
  await expect.poll(() => box(page).evaluate((box: HTMLTextAreaElement) => box.value.length)).toBe(limit - 2);
  await box(page).evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(box.value.length, box.value.length));
  await box(page).pressSequentially('"on');
  // The box itself takes what little is added now, and the page has nothing to do with it.
  await site.paste([], { text: 'e more"]', target: box(page), ignored: true });
  const state = () => box(page).evaluate((box: HTMLTextAreaElement) => [box.value.length, box.value.slice(-3), box.readOnly]);
  await expect.poll(state).toEqual([limit + 1, '"on', false]);
  // Of two large ones that are pasted one after the other the second is there.
  await site.paste([], { text: `[${'"first",'.repeat(450_000)}1]`, target: box(page) });
  await expect(note(page)).toBeVisible();
  await site.paste([], { text: `[${'"second",'.repeat(400_000)}1]`, target: box(page) });
  await expect.poll(() => box(page).evaluate((box: HTMLTextAreaElement) => box.value.slice(0, 9))).toBe('["second"');
});
