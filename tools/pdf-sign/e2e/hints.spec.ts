import { expect, rawPdf, stream, test } from '@jackofsome/e2e';

// Whoever has the page read out hears the name of a field, and a form writes what it asks above the places of its buttons.
test('round buttons are called what the form asks, and not what a program calls them', async ({ page, site }) => {
  const button = (x: number, state: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Parent 10 0 R /Rect [${x} 100 ${x + 20} 120] /AS /Off /AP << /N << /${state} 20 0 R /Off 21 0 R >> >> >>`;
  await site.open('/pdf-sign');
  await site.drop([rawPdf('tax.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] >> >>', 2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [11 0 R 12 0 R] >>',
    10: '<< /FT /Btn /Ff 49152 /T (topmostSubform[0].Page1[0].c1_1[0]) /TU (Married filing jointly) /Kids [11 0 R 12 0 R] >>', 11: button(40, 'Yes'), 12: button(80, 'No'),
    20: stream('0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'), 21: stream('0 0 20 20 re s', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
  })]);
  await expect(page.getByRole('radio', { name: 'Married filing jointly' })).toHaveCount(2);
  await expect(page.getByRole('radio', { name: 'topmostSubform' })).toHaveCount(0);
});
