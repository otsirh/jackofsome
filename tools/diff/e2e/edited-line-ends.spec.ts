import { expect, test, textFile, textOf } from '@jackofsome/e2e';

const lease = (lineEnd: string) => textFile('lease.txt', `Rent: 500 EUR${lineEnd}Term: one year${lineEnd}`);

test('a letter typed and taken away again changes nothing', async ({ page, site }) => {
  const before = page.getByRole('textbox', { name: 'Old version' });
  const after = page.getByRole('textbox', { name: 'New version' });
  const status = page.getByRole('status');
  await site.open('/diff');
  await site.drop(lease('\r\n'), after);
  for (const [lineEnd, verdict] of [['\r\n', 'The texts are exactly the same.'], ['\n', 'The texts differ only in line endings']] as const) {
    await site.drop(lease(lineEnd), before);
    await expect(status).toContainText(verdict);
    await after.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(4, 4));
    await after.pressSequentially('al');
    // The second letter is next to the first, so the cursor has stayed where it was.
    await expect(after).toHaveValue('Rental: 500 EUR\nTerm: one year\n');
    await expect(status).toHaveText('1 line changed');
    await after.press('Backspace');
    await after.press('Backspace');
    await expect(status).toContainText(verdict);
  }
});

test('a text pasted over a file does not get the line ends of that file', async ({ page, site }) => {
  const after = page.getByRole('textbox', { name: 'New version' });
  const text = textOf(lease('\n'));
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill(text);
  await site.drop(textFile('old lease.txt', 'Rent: 500 EUR\r\nTerm: half a year\r\n'), after);
  await expect(page.getByRole('status')).toHaveText('1 line changed');
  // The clipboard of the computer stays out of this: the page is told of a paste, and then the text is there.
  await site.paste([], { text, target: after, ignored: true });
  await after.fill(text);
  await expect(page.getByRole('status')).toHaveText('The texts are exactly the same.');
});
