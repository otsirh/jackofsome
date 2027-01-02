import { expect, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

/** The colour of a signature unless another one is chosen. */
const BLUE = '#1c3296';
const READ_ONLY = 1;
const [WIDTH, HEIGHT] = [595, 842];
/** Where each field is, from the top left of the page. None of them can be filled in. */
const PLACES = {
  buyer: { x: 100, y: 100, width: 240, height: 80, says: '/FT /Sig' },
  kind: { x: 100, y: 250, width: 240, height: 30, says: `/FT /Ch /Opt [(One) (Two)] /V (One)`, list: true },
  name: { x: 100, y: 350, width: 240, height: 30, says: '/FT /Tx /V (Ivan)' },
  agreed: { x: 100, y: 450, width: 30, height: 30, says: '/FT /Btn' },
};
const fields = Object.entries(PLACES).map(([name, { x, y, width, height, says, ...rest }]) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /T (${name}) ${says} /Ff ${READ_ONLY | ('list' in rest ? 1 << 17 : 0)} `
  + `/Rect [${x} ${HEIGHT - y - height} ${x + width} ${HEIGHT - y}] >>`);
const ids = fields.map((_, index) => `${10 + index} 0 R`).join(' ');
const form = rawPdf('form.pdf', {
  ...rawPages([''], `/Annots [${ids}]`),
  1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ids}] /DA (/Helv 12 Tf 0 g) >> >>`,
  ...Object.fromEntries(fields.map((field, index) => [10 + index, field])),
});

test('“Sign here” signs, also in a field that the form lets nobody fill in', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(form);
  // Whoever has just written something still has that tool.
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.getByText('Sign here', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await site.drag(dialog.locator('canvas'), [40, 120], [240, 60]);
  await dialog.getByRole('button', { name: 'Place signature' }).click();
  await expect(page.getByText('Sign here', { exact: true })).toBeHidden();

  const signed = (await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })))).find(BLUE, 40)!;
  const { x, y, width, height } = PLACES.buyer;
  expect(signed.x).toBeGreaterThanOrEqual(x - 1);
  expect(signed.y).toBeGreaterThanOrEqual(y - 1);
  expect(signed.x + signed.width).toBeLessThanOrEqual(x + width + 1);
  expect(signed.y + signed.height).toBeLessThanOrEqual(y + height + 1);
});

test('a click of a tool goes through a field that nobody can fill in, and onto the page', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(form);
  const sheet = page.getByRole('region', { name: 'Page 1', exact: true });
  /** To the right in each of them, where there is no tag. */
  const at = ({ x, y, width, height }: (typeof PLACES)['buyer']): [number, number] => [x + width - 12, y + height / 2];
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  for (const [index, place] of Object.values(PLACES).entries()) {
    await site.clickAt(sheet, at(place), WIDTH);
    await expect(page.getByRole('application', { name: 'Check', exact: true })).toHaveCount(index + 1);
  }
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await site.clickAt(sheet, [200, PLACES.kind.y + 15], WIDTH);
  await page.keyboard.type('Both');

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages[0]!.text).toContain('Both');
  const look = await looks.pdf(saved);
  for (const [name, place] of Object.entries(PLACES)) {
    const [x, y] = at(place);
    expect(look.part({ x: x - 9, y: y - 9, width: 18, height: 18 }).find('#000000', 60), `The tick on “${name}”`).not.toBeNull();
  }
});
