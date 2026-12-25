import { brokenGradient, expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

test('a page that cannot be drawn says so, and is saved with what is on it', async ({ page, site }) => {
  site.expectError(/^console\.error: IndexSizeError: /);
  await site.open('/pdf-pages');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['First', 'Second']),
    3: `<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Shading << /Gradient ${brokenGradient} >> >>`,
    7: stream('BT /F1 20 Tf 60 742 Td (Second) Tj ET /Gradient sh'),
  }));
  await expect(page.getByRole('button', { name: 'Page 2. ' })).toContainText('This page cannot be shown here. What is on it stays in the file.');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['First', 'Second']);
});
