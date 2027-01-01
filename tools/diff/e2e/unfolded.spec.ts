import { expect, test } from '@jackofsome/e2e';

test('lines that somebody has unfolded stay on the page while they go on typing', async ({ page, site }) => {
  const lines = Array.from({ length: 100 }, (_, index) => `Line ${index + 1}.`);
  const newer = page.getByRole('textbox', { name: 'New version' });
  const table = page.getByRole('table');
  const folds = table.getByRole('button');
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill(lines.join('\n'));
  await newer.fill(lines.with(49, 'Line 50!').join('\n'));
  await expect(folds).toHaveText(['Show 46 more unchanged lines', 'Show 47 more unchanged lines']);
  await folds.first().click();
  await expect(folds).toHaveText(['Show 47 more unchanged lines']);

  // A new line above them, and then a change in one of them.
  await newer.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(0, 0));
  await newer.pressSequentially('Title\n');
  await expect(table).toContainText('Title');
  await expect(table).toContainText('Line 20.');
  await expect(folds).toHaveText(['Show 47 more unchanged lines']);
  await newer.evaluate((box: HTMLTextAreaElement) => box.setSelectionRange(box.value.indexOf('.\nLine 21.'), box.value.indexOf('.\nLine 21.')));
  await newer.pressSequentially(' and more');
  await expect(table).toContainText('Line 20 and more.');
  await expect(table).toContainText('Line 30.');
  await expect(folds).toHaveText(['Show 47 more unchanged lines']);

  await page.getByRole('button', { name: 'Swap' }).click();
  await expect(page.getByRole('status')).toHaveText('2 lines changed, 1 removed');
  await expect(folds).toHaveText(['Show 47 more unchanged lines']);
});
