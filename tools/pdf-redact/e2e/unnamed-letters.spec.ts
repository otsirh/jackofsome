import { expect, insideFont, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

test('a name whose letters the file does not name is not taken for a scan, and not for text that is nowhere else', async ({ page, site }) => {
  // Many programs number the letters of a document as they come. "М" is 33 here, which is "!" everywhere else.
  const name = 'Мартин Желев';
  const letters = [...new Set(name.replace(' ', ''))];
  const codes = Array.from(name, (letter) => (letter === ' ' ? 32 : 33 + letters.indexOf(letter)));
  const line = stream(`BT /F1 20 Tf 60 742 Td <${Buffer.from(codes).toString('hex')}> Tj ET`);
  await site.open('/pdf-redact');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['', '']),
    3: '<< /Font << /F1 10 0 R >> >>',
    5: line,
    7: line,
    ...await insideFont(10, { 32: ' ', ...Object.fromEntries(letters.map((letter, index) => [33 + index, letter])) }),
  }));

  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [50, 75], [250, 115], 595);
  await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const outcome = page.getByRole('status');
  await expect(outcome).not.toContainText('the page is a scan');
  await expect(outcome.locator('p:has-text("does not say which letter") + ul > li')).toHaveText(['\ufffd'.repeat(6) + ' ' + '\ufffd'.repeat(5)]);
});
