import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

test('a name that goes on in the next line is found, and the button covers both parts of it', async ({ page, site, looks }) => {
  const size = 24;
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', [
    { text: [{ text: 'Alexandra Christodoulopoulos', x: 60, y: 100, size }] },
    { text: [{ text: 'Signed by Alexandra Christo-', x: 60, y: 100, size }, { text: 'doulopoulos on 5 May', x: 60, y: 130, size }] },
    // Each line goes right across the table, so the amounts stand between the two parts of the name.
    { text: [
      { text: 'Alexandra', x: 60, y: 100, size }, { text: '12.05', x: 400, y: 100, size },
      { text: 'Christodoulopoulos', x: 60, y: 130, size }, { text: '19.40', x: 400, y: 130, size },
    ] },
  ]));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [50, 75], [450, 110], 595);
  const download = page.getByRole('button', { name: 'Download PDF' });
  await download.click();
  const warning = page.getByRole('alert');
  await expect(warning.getByRole('listitem')).toHaveText(['Alexandra ChristodoulopoulosPage 2Page 3']);

  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 4.');
  const saved = await site.download(download);
  await expect(page.getByRole('status')).toContainText('It is not there');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', '']);

  const paper = await looks.pdf(saved, { page: 2 });
  const look = (x: number, y: number, width: number) => paper.part({ x, y, width, height: 15 });
  for (const part of [look(200, 85, 140), look(65, 115, 100)]) expect(part).toLookLike('#000000', { within: 0 });
  // The words beside them can still be read.
  for (const part of [look(62, 85, 80), look(205, 115, 80)]) expect(part.find('#ffffff', 0)).not.toBeNull();
});
