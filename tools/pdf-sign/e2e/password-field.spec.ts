import { expect, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

const [ONLY_TO_READ, PASSWORD] = [1, 1 << 13];
const SECRET = 'hunter2';
/** A field of 200 by 20 points. */
const field = (bottom: number, name: string, flags = 0, more = '') =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 ${bottom} 250 ${bottom + 20}] /FT /Tx /T (${name}) /Ff ${flags} ${more} >>`;

test('a field for a password cannot be typed into, and shows nothing of what is in it', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R 7 0 R] /DA (/Helv 12 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R 5 0 R 6 0 R 7 0 R] >>',
    4: field(250, 'Name'),
    5: field(190, 'New password', PASSWORD),
    6: field(130, 'Old password', PASSWORD, `/V (${SECRET})`),
    // pdf.js draws this one into the page by itself, with the letters that the file has there.
    7: field(70, 'Master password', PASSWORD | ONLY_TO_READ, `/V (${SECRET}) /AP << /N 8 0 R >>`),
    8: stream(`BT /Helv 18 Tf 90 4 Td (${SECRET}) Tj ET`, '/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /Helv 9 0 R >> >>'),
    9: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  }));
  await expect(page.getByRole('status').filter({ hasText: 'This form asks for a password.' })).toBeVisible();

  const [fresh, old, master] = ['New password', 'Old password', 'Master password'].map((name) => page.getByRole('textbox', { name, exact: true }));
  await expect(fresh!).toHaveValue('');
  for (const one of [fresh!, old!, master!]) await expect(one).toBeDisabled();
  // Neither does a click put a text there that belongs to no field.
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [150, 100], 300);
  await page.keyboard.type('typed');
  await expect(page.getByRole('region', { name: 'Page 1' }).locator('textarea, [data-item]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Select' }).click();

  for (const one of [old!, master!]) expect(await one.inputValue()).toMatch(/^•+$/);
  expect(await page.content()).not.toContain(SECRET);
  // The file has the letters behind the dots.
  const look = await looks.screen(master!);
  const from = Math.round(look.width * 0.4);
  expect(look.part({ x: from, y: 2, width: from, height: look.height - 4 })).toLookLike('#e9edf0');
  await site.expectAccessible();

  await page.getByRole('textbox', { name: 'Name' }).fill('Мария Петрова');
  const saved = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(saved.pages[0]!.annotations.map(({ field, value }) => [field, value])).toEqual([
    ['Name', 'Мария Петрова'], ['New password', ''], ['Old password', SECRET], ['Master password', SECRET],
  ]);
});
