import { expect, test, textOf, type Page } from '@jackofsome/e2e';

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What the page has made of the text: a tree, the text laid out, or what is wrong with it. */
const result = (page: Page) => page.locator('section[aria-live]');

/**
 * Puts another text into the box and presses a button right after that. The page gets no time in between, so it still shows
 * what it has made of the text from before, as it does for longer when the text has megabytes.
 */
async function typeAndPress(page: Page, text: string, name: string): Promise<void> {
  await button(page, name).evaluate((button: HTMLElement, text) => {
    const box = document.querySelector('textarea')!;
    box.focus();
    box.select();
    document.execCommand('insertText', false, text);
    button.click();
  }, text);
}

/** Keeps what is copied: only Chromium lets a test look into the clipboard. As in Safari, once the press is over it is too late. */
async function keepCopies(page: Page): Promise<() => Promise<string[]>> {
  const copies = await page.evaluateHandle(() => {
    const copies: string[] = [];
    navigator.clipboard.writeText = async (text) => {
      if (window.event?.type !== 'click') throw new DOMException('The press is over', 'NotAllowedError');
      copies.push(text);
    };
    return copies;
  });
  return () => copies.jsonValue();
}

test('Download and Copy give what is in the box when they are pressed, also right after a change', async ({ page, site }) => {
  await site.open('/json');
  const copies = await keepCopies(page);
  await input(page).fill('{"text": "first"}');
  const laidOut = await site.download(() => typeAndPress(page, '{"text": "second"}', 'Download'));
  await typeAndPress(page, '{"text": "third"}', 'Copy');
  await button(page, 'One line').click();
  const onOneLine = await site.download(() => typeAndPress(page, '{"text": "fourth"}', 'Download'));
  expect([laidOut, onOneLine].map(textOf)).toEqual(['{\n  "text": "second"\n}', '{"text":"fourth"}']);
  expect(await copies()).toEqual(['{\n  "text": "third"\n}']);
  await expect(result(page)).toContainText('{"text":"fourth"}');
});

test('a text that is no JSON any more is not handed over, and the page says what is wrong with it', async ({ page, site }) => {
  await site.open('/json');
  const copies = await keepCopies(page);
  for (const name of ['Download', 'Copy']) {
    await input(page).fill('{"text": "whole"}');
    await typeAndPress(page, '{"text": broken}', name);
    await expect(result(page)).toContainText('“b” cannot be here.');
  }
  expect(await copies()).toEqual([]);
  // A file with the text from before would come ahead of this one.
  await input(page).fill('{"text": "mended"}');
  expect(textOf(await site.download(button(page, 'Download')))).toBe('{\n  "text": "mended"\n}');
});

test('the path and the value of a row are not copied any more once the text has changed', async ({ page, site }) => {
  await site.open('/json');
  const copies = await keepCopies(page);
  await input(page).fill('{"first": "Maria", "last": "Petrova"}');
  await button(page, 'first: "Maria"').click();
  await button(page, 'Copy path').click();
  await button(page, 'Copy value').click();
  expect(await copies()).toEqual(['first', 'Maria']);

  await button(page, 'last: "Petrova"').click();
  await typeAndPress(page, '{"first": "Ivan", "last": "Petrov"}', 'Copy path');
  await button(page, 'last: "Petrov"').click();
  await typeAndPress(page, '{"first": "Ivan", "last": "Ivanov"}', 'Copy value');
  await expect(result(page)).toContainText('"Ivanov"');

  // Pressed in the very moment in which the new text is on the screen, too.
  await button(page, 'last: "Ivanov"').click();
  await result(page).evaluate((result) => {
    const press = () => [...result.querySelectorAll('button')].find(({ textContent }) => textContent === 'Copy value')?.click();
    new MutationObserver(() => result.textContent.includes('"Todorova"') && press()).observe(result, { subtree: true, childList: true, characterData: true });
  });
  await input(page).fill('{"first": "Ana", "last": "Todorova"}');
  await expect(result(page)).toContainText('"Todorova"');
  await expect(button(page, 'Copy value')).toBeHidden();
  expect(await copies()).toEqual(['first', 'Maria']);
});

test('"Show in text" marks the mistake where it is now, and nothing if there is none any more', async ({ page, site }) => {
  await site.open('/json');
  const marked = () => input(page).evaluate((box: HTMLTextAreaElement) => box.value.slice(box.selectionStart, box.selectionEnd));
  await input(page).fill('[tru]');
  await typeAndPress(page, '["a", nul]', 'Show in text');
  expect(await marked()).toBe('n');
  await typeAndPress(page, '["a", null]', 'Show in text');
  expect(await marked()).toBe('');
});
