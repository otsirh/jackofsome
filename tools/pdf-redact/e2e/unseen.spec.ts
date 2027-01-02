import { brokenStencil, expect, rawPages, rawPdf, stream, test, type Page } from '@jackofsome/e2e';

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
const download = (page: Page) => page.getByRole('button', { name: 'Download PDF' });
const note = 'Something on this page cannot be shown here. It stays in the file.';

/** What all the pages have to draw with. The second font is one in name only. */
const resources = `<<
  /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /Odd << /Type /Font /Subtype /Type0 /BaseFont /Any /Encoding /Identity-H >> >>
  /XObject << /Stencil 30 0 R >>
>>`;

test('pages with something on them that nobody could see are named before the file is handed over', async ({ page, site }) => {
  await site.open('/pdf-redact');
  // The stencil is damaged, and so is a picture that stands among the commands of its page.
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['Maria Petrova', '', '', 'Rent: 500', 'Sound', 'Sound', '']),
    3: resources,
    7: stream('q 200 0 0 100 60 642 cm /Stencil Do Q'),
    9: stream(`q 200 0 0 100 60 642 cm BI /W 8 /H 8 /CS /G /BPC 8 /F /Fl ID ${'\x05'.repeat(64)} EI Q`),
    17: stream('BT /Odd 20 Tf 60 742 Td (Phone: 0888 123 456) Tj ET'),
    30: brokenStencil(),
  }));
  for (const number of [2, 3]) {
    await paper(page, number).scrollIntoViewIfNeeded();
    await expect(paper(page, number)).toContainText(note);
  }
  // It has the same things at hand as they have, and nothing is wrong with what it draws.
  await paper(page, 1).scrollIntoViewIfNeeded();
  await expect(paper(page, 1).locator('canvas')).toBeVisible();
  await expect(paper(page, 1)).not.toContainText(note);

  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  await download(page).click();
  // Nobody has looked at the last one.
  const warning = page.getByRole('alert').filter({ hasText: 'Not everything can be shown' });
  await expect(warning).toContainText('On pages 2, 3, and 7 there is something that cannot be shown here, so you may not have seen it.');
  await expect(warning).toContainText('The rest of the new file was searched');
  await warning.getByRole('button', { name: 'Page 7' }).click();
  await expect(paper(page, 7)).toBeInViewport();
  await expect(paper(page, 7)).toContainText(note);

  const saved = await site.download(warning.getByRole('button', { name: 'Download as it is' }));
  expect(saved).toHold('Phone: 0888 123 456');
  expect(saved).not.toHold('Maria Petrova');
  await expect(warning.getByRole('button', { name: 'Download as it is' })).toBeHidden();
});

test('nobody is told to put a box on a page if it would be turned down with one as well', async ({ page, site }) => {
  await site.open('/pdf-redact');
  // What the second page draws says that it is packed, and is not. A new file cannot be made of it, not even with a picture of the page.
  await site.drop(rawPdf('contract.pdf', { ...rawPages(['Maria Petrova', '']), 7: stream('BT /F1 20 Tf 60 742 Td (Rent: 500) Tj ET', '/Filter /FlateDecode') }));
  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  await download(page).click();
  await expect(page.getByRole('alert')).toContainText('The file was not saved. Page 2 cannot be shown whole here');
});
