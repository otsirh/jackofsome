import { brokenGradient, brokenStencil, expect, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

test('whoever signs a contract is told that not all of it can be shown', async ({ page, site }) => {
  site.expectError(/^console\.error: IndexSizeError: /);
  await site.open('/pdf-sign');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['Rent: 500', '', '']),
    3: `<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Shading << /Gradient ${brokenGradient} >> /XObject << /Stencil 30 0 R >> >>`,
    7: stream('BT /F1 20 Tf 60 742 Td (Deposit: 1000) Tj ET q 200 0 0 100 60 542 cm /Stencil Do Q'),
    9: stream('BT /F1 20 Tf 60 742 Td (Notice: 3 months) Tj ET /Gradient sh'),
    30: brokenStencil(),
  }));
  const notes = ['', 'Something on this page cannot be shown here. It stays in the file.', 'This page cannot be shown here. What is on it stays in the file.'];
  for (const [index, note] of notes.entries()) {
    const sheet = page.getByRole('region', { name: `Page ${index + 1}`, exact: true });
    await sheet.scrollIntoViewIfNeeded();
    await expect(sheet).toHaveText(note);
  }
});
