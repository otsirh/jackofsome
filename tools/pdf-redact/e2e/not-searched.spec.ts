import { expect, rawPages, rawPdf, test } from '@jackofsome/e2e';

test('whoever takes a file as it is, with a name still in it, is told that its scans were not searched', async ({ page, site }) => {
  const notSearched = 'Text inside pictures and scanned pages cannot be searched. Look through those yourself.';
  await site.open('/pdf-redact');
  await site.drop(rawPdf('contract.pdf', rawPages(['Maria Petrova', 'Signed by Maria Petrova'])));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [55, 78], [310, 108], 595);
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('The same text is in other places too');
  await expect(warning).toContainText(notSearched);

  const asItIs = warning.getByRole('button', { name: 'Download as it is' });
  await site.download(asItIs);
  await expect(asItIs).toHaveCount(0);
  await expect(warning).toContainText(notSearched);
});
