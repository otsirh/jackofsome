import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, pdf, readPdf, test, type TestFile } from '@jackofsome/e2e';

/** Forty invoices in one file, put together by a program that takes no trouble: every page brings its own copy of the font. */
async function invoices(): Promise<TestFile> {
  const letterhead = await PDFDocument.load((await pdf('letterhead.pdf', ['Пекарна „Кестен“, invoice'])).bytes);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont('Helvetica');
  for (let number = 1; number <= 40; number++) {
    const [page] = await doc.copyPages(letterhead, [0]);
    doc.addPage(page).drawText(`Number ${number}`, { x: 60, y: 700, size: 14, font });
  }
  return { name: 'invoices.pdf', bytes: await doc.save() };
}

test('a font that every page has a copy of is in the new file once, and every page still has its letters', async ({ page, site, looks }) => {
  const original = await invoices();
  expect(original.bytes.length).toBeGreaterThan(100_000);
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"50","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText('Nothing was lost: the file was only packed more tightly.')).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(50_000);

  const texts = async (file: TestFile) => (await readPdf(file)).pages.map(({ text }) => text);
  expect(await texts(saved)).toEqual(await texts(original));
  expect((await texts(saved))[39]).toContain('Пекарна „Кестен“, invoice');
  for (const number of [1, 40]) expect(await looks.pdf(saved, { page: number })).toLookLike(await looks.pdf(original, { page: number }), { within: 0 });
});
