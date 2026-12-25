import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

const WIDTH = 595;

/**
 * Two pages that do not put back what they change, which no reader minds: the first one goes on at half its size, and
 * the second one ends in the middle of a layer that is switched off.
 */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['', '']),
  1: '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [8 0 R] /D << /OFF [8 0 R] >> >> >>',
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Properties << /Draft 8 0 R >> >>',
  5: stream('0.5 0 0 0.5 0 0 cm q BT /F1 40 Tf 120 1484 Td (Contract) Tj ET'),
  7: stream('BT /F1 20 Tf 60 742 Td (Annex) Tj ET /OC /Draft BDC BT /F1 20 Tf 60 700 Td (To be discussed) Tj ET'),
  8: '<< /Type /OCG /Name (Draft) >>',
});

test('a text lands where it was put and can be seen, whatever the page leaves open', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(contract);
  for (const name of ['Page 1', 'Page 2']) {
    await site.clickAt(page.getByRole('region', { name }), [200, 400], WIDTH);
    await page.keyboard.type('Signed');
    await page.keyboard.press('Escape');
  }

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const { pages } = await readPdf(saved);
  expect(pages).toHaveLength(2);
  for (const [index, { items }] of pages.entries()) {
    const name = `Page ${index + 1}`;
    // A click marks the middle of the letters, and they stand on a line a little lower. A pixel of a phone is nearly two points.
    expect(items.find(({ text }) => text === 'Signed'), name).toBeNear({ x: 200, y: 403.6, size: 12 }, 2);
    // What is in a hidden layer is read too, but not shown.
    const look = await looks.pdf(saved, { page: index + 1 });
    expect(look.part({ x: 195, y: 390, width: 60, height: 20 }), name).not.toLookLike('#ffffff');
  }
});
