import { expect, test } from '@jackofsome/e2e';
import { button, draft, openPaper, paste, RED, WIDTH } from './lines.ts';

// Whoever presses a button by voice does not take the focus from the text box first, as a mouse, a finger and the keyboard do.

test('a text that is still being typed is in the file, however the button was pressed', async ({ page, site, looks }) => {
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    return dialog.accept();
  });
  await openPaper(page, site);
  await paste(page, site, [40, 60], 'Sofia');
  await expect(draft(page)).toBeFocused();
  const file = await site.download(() => button(page, 'Download').dispatchEvent('click'));
  const text = (await looks.picture(file)).find(RED, 60);
  expect(text, 'The text in the file').toMatchObject({ x: expect.closeTo(40, -1), y: expect.closeTo(60, -1.5) });

  // The person has all of it, so nobody is asked.
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
  expect(asked).toEqual([]);
});

test('a text that is still being typed is in the copy, however the button was pressed', async ({ page, site, looks }) => {
  await openPaper(page, site);
  // Only Chromium lets a test look into the clipboard, so the page keeps what was on its way there.
  await page.evaluate(() => {
    navigator.clipboard.write = async ([item]) => void Object.assign(window, { copied: await item!.getType('image/png') });
  });
  await paste(page, site, [40, 60], 'Sofia');
  await button(page, 'Copy').dispatchEvent('click');
  await expect(button(page, 'Copy')).toHaveText('Copied');
  const bytes = await page.evaluate(async () => new Uint8Array(await (window as unknown as { copied: Blob }).copied.arrayBuffer()));
  const copy = await looks.picture({ bytes });
  expect(copy.width).toBe(WIDTH);
  expect(copy.find(RED, 60), 'The text in the copy').not.toBeNull();
});
