import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

/** A form that somebody has filled in. */
const filled = (person: string, agrees: boolean) => pdf('form.pdf', [{
  text: 'Form',
  draw: (sheet, { doc, font }) => {
    const name = doc.getForm().createTextField('name');
    name.addToPage(sheet, { x: 100, y: 642, width: 300, height: 20, font });
    name.setText(person);
    const box = doc.getForm().createCheckBox('agrees');
    box.addToPage(sheet, { x: 100, y: 602, width: 14, height: 14 });
    if (agrees) box.check();
  },
}]);

/** The forms of two people in one file, put together the way that many programs do it. */
async function joined() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const { bytes } of [await filled('Ivan Petrov', true), await filled('Maria Ilieva', false)]) {
    for (const page of await doc.copyPages(await PDFDocument.load(bytes), [0])) doc.addPage(page);
  }
  return { name: 'joined.pdf', bytes: await doc.save({ updateFieldAppearances: false }) };
}

/** What the fields of a page show. */
const on = (page: Page, number: number) => {
  const sheet = page.getByRole('region', { name: `Page ${number}`, exact: true });
  return { name: sheet.getByRole('textbox'), agrees: sheet.getByRole('checkbox') };
};

test('two filled copies of a form in one file each keep their own answers', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await joined());
  const [ivan, maria] = [on(page, 1), on(page, 2)];
  await expect(ivan.name).toHaveValue('Ivan Petrov');
  await expect(ivan.agrees).toBeChecked();
  await expect(maria.name).toHaveValue('Maria Ilieva');
  await expect(maria.agrees).not.toBeChecked();

  await ivan.name.fill('Petar Petrov');
  await maria.agrees.check();
  await ivan.agrees.uncheck();
  await expect(maria.name).toHaveValue('Maria Ilieva');
  await expect(maria.agrees).toBeChecked();
  // Undo takes back what was done in one of them, and only there.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(ivan.agrees).toBeChecked();
  await expect(maria.agrees).toBeChecked();

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const { pages } = await readPdf(saved);
  // With names of their own no other program takes the two for one.
  expect(pages.map(({ annotations }) => annotations.map(({ field, value }) => [field, value]))).toEqual([
    [['name', 'Petar Petrov'], ['agrees', 'Yes']], [['name_2', 'Maria Ilieva'], ['agrees_2', 'Yes']],
  ]);
});
