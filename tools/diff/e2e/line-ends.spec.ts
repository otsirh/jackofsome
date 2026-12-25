import { expect, test, textFile } from '@jackofsome/e2e';

const lease = (lineEnd: string) => textFile('lease.txt', `Rent: 500 EUR${lineEnd}Term: one year${lineEnd}`);

test('files that differ only in their line ends are not called the same', async ({ page, site }) => {
  const before = page.getByRole('textbox', { name: 'Old version' });
  await site.open('/diff');
  await site.drop(lease('\n'), before);
  await site.drop(lease('\r\n'), page.getByRole('textbox', { name: 'New version' }));
  await expect(page.getByRole('status')).toContainText('The texts differ only in line endings');
  await site.drop(lease('\r\n'), before);
  await expect(page.getByRole('status')).toHaveText('The texts are exactly the same.');
});
