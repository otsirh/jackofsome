import { expect, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

test('a form is seen and saved although the name of a field is no text', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(rawPdf('form.pdf', {
    ...rawPages(['Maria Petrova', 'Rent: 500']),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R] >> >>',
    6: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 7 0 R /Annots [20 0 R 21 0 R] >>',
    20: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T [1] /V (500) /Rect [100 400 500 500] /AP << /N 22 0 R >> >>',
    21: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (city) /V (Plovdiv) /Rect [100 200 500 300] /AP << /N 23 0 R >> >>',
    22: stream('1 0 0 rg 0 0 400 100 re f', '/Type /XObject /Subtype /Form /BBox [0 0 400 100]'),
    23: stream('0 0 1 rg 0 0 400 100 re f', '/Type /XObject /Subtype /Form /BBox [0 0 400 100]'),
  }));
  const sheet = paper(page, 2).locator('canvas');
  await sheet.scrollIntoViewIfNeeded();
  await expect(paper(page, 2)).toHaveText('');
  const { width, height } = (await sheet.boundingBox())!;
  const look = await looks.screen(sheet);
  expect(look.at(width / 2, (height * (842 - 450)) / 842)).toBeColor('#ff0000');
  expect(look.at(width / 2, (height * (842 - 250)) / 842)).toBeColor('#0000ff');

  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  expect((await readPdf(saved)).pages[1]!.annotations).toContainEqual(expect.objectContaining({ field: 'city', value: 'Plovdiv' }));
  expect((await looks.pdf(saved, { page: 2 })).at(300, 842 - 450)).toBeColor('#ff0000');
});
