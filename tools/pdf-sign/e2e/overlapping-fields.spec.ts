import { expect, png, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

const WIDTH = 595;
const INK = '#1c3296';
/** Two lines of a form with a white ground. They are a little higher than the lines are apart, as where somebody has drawn them by hand. */
const line = (name: string, bottom: number) =>
  `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /F 4 /Rect [100 ${bottom} 300 ${bottom + 24}] /MK << /BG [1 1 1] >> /DA (/F1 12 Tf 0 g) >>`;
const form = rawPdf('form.pdf', {
  ...rawPages([''], '/Annots [6 0 R 7 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R] >> >>',
  6: line('name', 700),
  7: line('town', 680),
});

test('a signature on a line that covers the edge of the one above takes nothing from what is written there', async ({ page, site, looks }) => {
  const picture = Buffer.from(png('signature.png', 300, 60, INK).bytes).toString('base64');
  const kept = JSON.stringify({ src: `data:image/png;base64,${picture}`, width: 300, height: 60 });
  await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': kept } });
  await site.drop(form);
  const sheet = page.getByRole('region', { name: 'Page 1', exact: true });
  await sheet.getByRole('textbox', { name: 'name' }).fill('Ivan Petrov');
  const button = page.getByRole('button', { name: 'Download PDF' });
  const without = await site.download(button);

  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const [box, paper] = [(await page.getByRole('application', { name: 'Signature' }).boundingBox())!, (await sheet.boundingBox())!];
  const scale = paper.width / WIDTH;
  // On the right half of the lower line, over its upper edge.
  await site.drag(sheet, [(box.x - paper.x + box.width / 2) / scale, (box.y - paper.y + box.height / 2) / scale], [250, 142], WIDTH);
  await page.keyboard.press('Escape');
  const saved = await site.download(button);
  await expect(page.getByRole('alert')).toBeHidden();

  // The name is in its field, and not on the page as well: Preview writes what is in a field by itself, and there it would be seen twice.
  const [read] = (await readPdf(saved)).pages;
  expect(read!.annotations.map(({ field, value }) => [field, value])).toEqual([['name', 'Ivan Petrov'], ['town', '']]);
  expect(read!.text).toBe('');
  const [before, after] = [await looks.pdf(without), await looks.pdf(saved)];
  const name = { x: 100, y: 118, width: 70, height: 24 };
  expect(before.part(name)).not.toLookLike('#ffffff');
  expect(after.part(name)).toLookLike(before.part(name));
  expect(after.find(INK)).toBeNear({ x: 175, y: 127, width: 150, height: 30 }, 2);
});
