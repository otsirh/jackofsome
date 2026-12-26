import { expect, rawPages, rawPdf, readPdf, stream, test, type Page, type TestFile } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';
const paper = (page: Page, number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });

/** The same file with one more version of an object in it. Its list of contents goes on leading to the one before. */
function withLater({ name, bytes }: TestFile, object: string): TestFile {
  const [, objects, list, start] = /^([^]*)(xref\n0 [^]*startxref\n)(\d+)\n%%EOF\n$/.exec(Buffer.from(bytes).toString('latin1'))!;
  return { name, bytes: Buffer.from(`${objects}${object}${list}${Number(start) + object.length}\n%%EOF\n`, 'latin1') };
}

test('of two versions of a page the one that was shown is in the new file', async ({ page, site }) => {
  const later = 'BT /F1 20 Tf 60 742 Td (Never shown) Tj ET';
  await site.open('/pdf-redact');
  await site.drop(withLater(rawPdf('contract.pdf', rawPages([NAME, 'Rent: 500'])), `7 0 obj\n<< /Length ${later.length} >>\nstream\n${later}\nendstream\nendobj\n`));
  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
  // Nobody has seen it, so nobody could put a box over it.
  expect(saved).not.toHold('Never shown');
  // The page was not made a picture for it.
  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  await expect(page.getByRole('status')).not.toContainText('Otherwise it would have looked different');
});

test('a page that would look different in the new file becomes a picture of what was shown', async ({ page, site, looks }) => {
  const pages = rawPages([NAME, '', 'Phone: 0888 123 456']);
  // What the second page is painted with says that it is a catalog. Those are never taken over, because all the pages hang on them.
  const contract = rawPdf('contract.pdf', {
    ...pages,
    3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /Pattern << /P1 30 0 R >> >>',
    7: stream('BT /F1 20 Tf 60 742 Td (Rent: 500) Tj ET /Pattern cs /P1 scn 60 400 240 200 re f'),
    30: '<< /Type /Catalog /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [60 0 300 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> >> >>',
  });
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  await expect(page.getByRole('status')).toContainText('1 page is now a picture, with nothing under its boxes.');
  await expect(page.getByRole('status')).toContainText('1 more page is now a picture. Otherwise it would have looked different in the new file.');
  expect(await looks.pdf(saved, { page: 2 })).toLookLike(await looks.pdf(contract, { page: 2 }), { within: 16, except: 0.01 });
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', 'Phone: 0888 123 456']);
  expect(saved).not.toHold(NAME);
});
