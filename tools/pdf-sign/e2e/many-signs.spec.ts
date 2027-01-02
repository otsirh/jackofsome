import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a letter with a great many accents can be saved like any other, and without a wait', async ({ page, site }, { project }) => {
  test.skip(project.name === 'chrome109', 'To lay out 64,000 of them takes it six seconds, and twice as many four times as long');
  const text = `a${'\u0301'.repeat(100_000)}`;
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{ draw: (page, { doc }) => doc.getForm().createTextField('name').addToPage(page, { x: 50, y: 600, width: 300, height: 24 }) }]));
  await page.getByRole('textbox', { name: 'name' }).fill(text);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const [field] = (await readPdf(saved)).pages[0]!.annotations;
  // Not by `toBe()`: where they differ, it would look for the place for minutes.
  expect(field!.value === text, 'All of it is in the field').toBe(true);
});
