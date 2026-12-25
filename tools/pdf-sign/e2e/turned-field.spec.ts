import { expect, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

/** A form on a sheet that lies on its side. Both the page and the field on it say that they are turned by -90, which is as good as 270. */
const form = rawPdf('form.pdf', {
  ...rawPages([''], '/Rotate -90 /Annots [6 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>',
  6: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /Rect [100 300 130 600] /F 4 /DA (/F1 14 Tf 0 g) /MK << /R -90 >> >>',
});

test('what is typed into a field turned by less than zero reads along it', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(form);
  await page.getByRole('textbox', { name: 'name' }).fill('Maria Petrova');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const [field] = (await readPdf(saved)).pages[0]!.annotations;
  expect(field).toMatchObject({ value: 'Maria Petrova', width: 300, height: 30 });
  // From where the field starts, on one line in the middle of it.
  expect((await looks.pdf(saved)).part(field!).find('#000000', 100)).toBeNear({ x: 2, y: 10, width: 86, height: 10 }, 3);
});
