import { expect, test, type Page } from '@jackofsome/e2e';
import { canvas, draft, drawn, expectSame, LINE, linesFrom, openPaper, WIDTH } from './lines.ts';

// A text copied from elsewhere brings characters along that each browser shows in its own way in a box for typing, and in
// another way once the text is drawn. What becomes of them is in `packages/kit/test/textBlock.test.ts`.

/** Pastes a text as a browser does: the page hears of it first, and what it does not put into the box itself, the browser does. */
const paste = (page: Page, text: string) => page.evaluate((text) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
  // Firefox leaves it out if it is handed over the usual way.
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  if (document.activeElement!.dispatchEvent(event)) document.execCommand('insertText', false, text);
}, text);

test('a pasted text has the same lines while it is open and once it is drawn, whatever there is between its words', async ({ page, site, looks }) => {
  await openPaper(page, site);
  const top = 60 - LINE / 2;
  for (const [from, pasted, text] of [
    ['a table', 'Name\tPrice\tTotal', 'Name    Price    Total'],
    ['Word, with Shift+Enter in it,', 'Rent\vWater', 'Rent\nWater'],
    // No line ends with a letter that is wider in one row of pixels than in the next, like a "t": in Chrome on a Mac, the box is one higher.
    ['a web page with soft hyphens', 'Die Schiff\u00adfahrts\u00adgesell\u00adschaften haben einen neuen Ver\u00adwaltungs\u00adplan', 'Die Schifffahrtsgesellschaften haben einen neuen Verwaltungsplan'],
  ] as const) {
    await site.clickAt(canvas(page), [60, 60], WIDTH);
    await expect(draft(page)).toBeFocused();
    await paste(page, pasted);
    await expect.soft(draft(page)).toHaveValue(text);
    const open = linesFrom(await looks.screen(canvas(page)), top);
    await page.keyboard.press('Escape');
    expectSame(linesFrom(await drawn(page, looks), top), open, 2, `once the text from ${from} is drawn`);
    await page.keyboard.press('Delete');
  }
});
