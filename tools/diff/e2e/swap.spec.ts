import { expect, test, textFile } from '@jackofsome/e2e';

test('a file that is on its way when the two sides change places goes along with its side', async ({ page, site }) => {
  await site.open('/diff');
  const [left, right] = [page.getByRole('textbox', { name: 'Old version' }), page.getByRole('textbox', { name: 'New version' })];
  await right.fill('Typed on the right');
  const letGo = await site.holdNextFile();
  await site.drop(textFile('notes.txt', 'Dropped on the left'), left);
  await page.getByRole('button', { name: 'Swap' }).click();
  await expect(left).toHaveValue('Typed on the right');

  await letGo();
  await expect(right).toHaveValue('Dropped on the left');
  await expect(left).toHaveValue('Typed on the right');
});
