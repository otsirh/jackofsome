import { expect, rawPages, rawPdf, readPdf, test } from '@jackofsome/e2e';

test('what a locked form already says is still there after more is filled in', async ({ page, site }) => {
  /** Two bytes to a character. One of the two of Ш is a round bracket, and of Щ too. */
  const unicode = (text: string) => `<${Buffer.from(`\ufeff${text}`, 'utf16le').swap16().toString('hex')}>`;
  const field = (name: string, value: string, bottom: number) =>
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /V ${value} /DA (/Helv 12 Tf 0 g) /F 4 /P 4 0 R /Rect [60 ${bottom} 400 ${bottom + 25}] >>`;
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    ...rawPages(['Form'], '/Annots [6 0 R 7 0 R 8 0 R 9 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R 8 0 R 9 0 R] /DA (/Helv 12 Tf 0 g) >> >>',
    6: field('name', unicode('Мария Шишкова'), 600),
    7: field('street', unicode('ул. Щит 5'), 550),
    8: field('entrance', '(2\\) left)', 500),
    9: field('town', '()', 450),
    10: `<< /Title ${unicode('Шумен')} /Author ${unicode('Щерев и син')} >>`,
  }, { trailer: '/Info 10 0 R', lock: { revision: 4, user: '' } }));
  await page.getByRole('textbox', { name: 'town' }).fill('Шумен');

  const saved = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(saved.info).toMatchObject({ Title: 'Шумен', Author: 'Щерев и син' });
  expect(saved.pages[0]!.items).toMatchObject([{ text: 'Form' }]);
  expect(saved.pages[0]!.annotations).toMatchObject([
    { field: 'name', value: 'Мария Шишкова' }, { field: 'street', value: 'ул. Щит 5' }, { field: 'entrance', value: '2) left' }, { field: 'town', value: 'Шумен' },
  ]);
});
