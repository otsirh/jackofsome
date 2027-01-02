import { expect, test, xfaForm } from '@jackofsome/e2e';

// As an office hands it out: it is filled in only in the other form that such a file has. Both groups ask for a name.
const form = {
  name: 'form.pdf',
  bytes: xfaForm(
    [['form[0].#subform[0].Name[0]'], ['form[0].#subform[0].Address[0]', '/Ff 4096'], ['form[0].#subform[0].Country[0]', '/DV (Bulgaria)'], ['form[0].#subform[0].Partner[0].Name[0]']],
    '<form><Name>Мария Иванова</Name><Address>Shipka 12</Address><Country/><Partner><Name/></Partner></form>',
  ),
};
const FILLED = ['Мария Иванова', 'Shipka 12', ''];

test('what an office has filled in is shown in its own field alone, and is still there when somebody has filled in the rest', async ({ page, site, looks }) => {
  const fields = page.getByRole('textbox');
  const expectIn = async (...values: string[]) => {
    await expect(fields).toHaveCount(values.length);
    for (const [index, value] of values.entries()) await expect(fields.nth(index)).toHaveValue(value);
  };
  await site.open('/pdf-sign');
  await site.drop(form);
  await expectIn(...FILLED, '');
  await fields.nth(3).fill('Ivan Petrov');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  // Any other program shows it as well: it is drawn in the file now.
  const look = await looks.pdf(saved);
  for (const [index, isFilled] of [true, true, false, true].entries()) {
    expect(Boolean(look.part({ x: 202, y: 84 + 30 * index, width: 216, height: 18 }).find('#000000', 60))).toBe(isFilled);
  }
  await site.open('/pdf-sign');
  await site.drop(saved);
  await expectIn(...FILLED, 'Ivan Petrov');
});

test('it comes along into a new file, too', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(form);
  await page.getByRole('button', { name: 'Delete: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  await site.open('/pdf-sign');
  await site.drop(saved);
  for (const [index, value] of [...FILLED, ''].entries()) await expect(page.getByRole('textbox').nth(index)).toHaveValue(value);
});
