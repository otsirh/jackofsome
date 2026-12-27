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
  const pages = rawPages([NAME, 'Rent: 500', 'Phone: 0888 123 456']);
  const field = (says: string) => `<< /Type /Annot /Subtype /Widget /F 4 ${says} >>`;
  const look = (color: string) => stream(`${color} rg 0 0 200 60 re f`, '/Type /XObject /Subtype /Form /BBox [0 0 200 60]');
  // On the second page a signature lies over a field. In the new file it is a stamp, and all of those are drawn before the fields.
  const contract = rawPdf('contract.pdf', {
    ...pages,
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R] >> >>',
    6: String(pages[6]).replace('/Contents', '/Annots [20 0 R 21 0 R] /Contents'),
    20: field('/FT /Tx /T (name) /V (Anna) /Rect [60 400 260 460] /AP << /N 22 0 R >>'),
    21: field('/FT /Sig /T (signature) /V 24 0 R /Rect [160 430 360 490] /AP << /N 23 0 R >>'),
    22: look('1 .8 0'),
    23: look('0 .4 1'),
    24: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 1 2 3] /Contents <00> >>',
  });
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page, 1), [55, 78], [300, 108], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  // Beside it stands that the signature is no longer valid.
  const outcome = page.getByRole('status').filter({ hasText: 'Downloaded and checked' });
  await expect(outcome).toContainText('1 page is now a picture, with nothing under its boxes.');
  await expect(outcome).toContainText('1 more page is now a picture. Otherwise it would have looked different in the new file.');
  expect(await looks.pdf(saved, { page: 2 })).toLookLike(await looks.pdf(contract, { page: 2 }), { within: 16, except: 0.01 });
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '', 'Phone: 0888 123 456']);
  expect(saved).not.toHold(NAME);
});
