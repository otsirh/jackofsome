import { brokenGradient, brokenPicture, expect, rawPages, rawPdf, stream, test, type Page } from '@jackofsome/e2e';

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

/** Something is wrong with both of its pages: a picture, and a gradient. */
const damaged = rawPdf('damaged.pdf', {
  ...rawPages(['', '']),
  3: `<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Picture 30 0 R >> /Shading << /Gradient ${brokenGradient} >> >>`,
  5: stream('192 0 0 64 60 642 cm /Picture Do'),
  7: stream('/Gradient sh'),
  30: brokenPicture(),
});

test('a page that cannot be shown whole says so, and is not saved as if that were all of it', async ({ page, site }) => {
  site.expectError(/^console\.error: IndexSizeError: /);
  await site.open('/pdf-redact');
  await site.drop(damaged);
  for (const [index, says] of ['A picture on this page cannot be read, so it is not shown here.', 'This page cannot be shown here. What is on it stays in the file.'].entries()) {
    await paper(page, index + 1).scrollIntoViewIfNeeded();
    await expect(paper(page, index + 1)).toContainText(says);
  }
  // It is no fault of the connection.
  await expect(page.getByRole('alert')).toBeHidden();

  for (const number of [1, 2]) {
    await site.drag(paper(page, number), [55, 70], [125, 110], 595);
    await page.getByRole('button', { name: 'Download PDF' }).click();
    await expect(page.getByRole('alert')).toContainText(`The file was not saved. Page ${number} cannot be shown whole here`);
    await page.getByRole('button', { name: 'Delete' }).click();
  }
});
