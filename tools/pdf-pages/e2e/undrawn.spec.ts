import { brokenGradient, brokenStencil, expect, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

const tile = (page: Page, number: number) => page.getByRole('button', { name: `Page ${number}. ` });

test('a page that cannot be drawn, or not all of it, says so, and is saved with what is on it', async ({ page, site }) => {
  site.expectError(/^console\.error: IndexSizeError: /);
  await site.open('/pdf-pages');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['First', '', '']),
    3: `<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Shading << /Gradient ${brokenGradient} >> /XObject << /Stencil 30 0 R >> >>`,
    7: stream('BT /F1 20 Tf 60 742 Td (Second) Tj ET /Gradient sh'),
    9: stream('BT /F1 20 Tf 60 742 Td (Third) Tj ET q 200 0 0 100 60 542 cm /Stencil Do Q'),
    30: brokenStencil(),
  }));
  await expect(tile(page, 2)).toContainText('This page cannot be shown here. What is on it stays in the file.');
  await expect(tile(page, 3)).toContainText('Something on this page cannot be shown here. It stays in the file.');
  await expect(tile(page, 1)).toHaveText('');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['First', 'Second', 'Third']);
});
