import { brokenGradient, brokenPicture, expect, rawPages, rawPdf, stream, test, type Page } from '@jackofsome/e2e';

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

/** Something is wrong with every page of it: a picture, a gradient, and a field whose name is no text. */
const damaged = rawPdf('damaged.pdf', {
  ...rawPages(['', '', 'Contract']),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [31 0 R] >> >>',
  3: `<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Picture 30 0 R >> /Shading << /Gradient ${brokenGradient} >> >>`,
  5: stream('192 0 0 64 60 642 cm /Picture Do'),
  7: stream('/Gradient sh'),
  8: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 9 0 R /Annots [31 0 R] >>',
  30: brokenPicture(),
  31: '<< /Type /Annot /Subtype /Widget /FT /Tx /T [1] /Rect [60 600 300 620] >>',
});

test('a page that cannot be shown whole says so, and is not saved as if that were all of it', async ({ page, site }) => {
  // The gradient, and the name.
  site.expectError(/^console\.error: IndexSizeError: /);
  site.expectError(/^console\.error: UnknownErrorException: .*charCodeAt is not a function/);
  await site.open('/pdf-redact');
  await site.drop(damaged);
  const unshown = 'This page cannot be shown here. What is on it stays in the file.';
  for (const [index, says] of ['A picture on this page cannot be read, so it is not shown here.', unshown, unshown].entries()) {
    await paper(page, index + 1).scrollIntoViewIfNeeded();
    await expect(paper(page, index + 1)).toContainText(says);
  }
  // It is no fault of the connection.
  await expect(page.getByRole('alert')).toBeHidden();

  for (const number of [1, 2, 3]) {
    await site.drag(paper(page, number), [55, 70], [125, 110], 595);
    await page.getByRole('button', { name: 'Download PDF' }).click();
    await expect(page.getByRole('alert')).toContainText(`The file was not saved. Page ${number} cannot be shown whole here`);
    await page.getByRole('button', { name: 'Delete' }).click();
  }
});
