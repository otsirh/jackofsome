import { expect, rawPages, rawPdf, test } from '@jackofsome/e2e';

test('a PDF without pages is turned down, and the next file opens', async ({ page, site }) => {
  site.expectError(/Error: no-pages/);
  await site.open('/pdf-redact');
  await site.drop(rawPdf('export.pdf', rawPages([])));
  await expect(page.getByRole('alert')).toHaveText('No pages were found in this PDF. Create it again, or ask the sender for a new one.');
  await expect(page.getByText('Drop a PDF here')).toBeVisible();
  await expect(page.getByRole('toolbar').or(page.getByRole('dialog'))).toHaveCount(0);

  await site.drop(rawPdf('contract.pdf', rawPages(['First', 'Second', 'Third'])));
  await expect(page.getByRole('region', { name: /^Page \d$/ })).toHaveCount(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
