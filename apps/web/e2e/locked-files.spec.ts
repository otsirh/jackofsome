import { expect, rawPages, rawPdf, readPdf, stream, test, type Page } from '@jackofsome/e2e';

/** Acrobat can lock nothing of a PDF but what is attached to it: here a contract, and a budget that has a mark on the first page. */
const offer = rawPdf('offer.pdf', {
  ...rawPages(['Offer', 'Maria Petrova']),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R] /DA (/Helv 12 Tf 0 g) >> /Names << /EmbeddedFiles << /Names [(1) << /F (contract.txt) /EF << /F 10 0 R >> >>] >> >> >>',
  4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 5 0 R /Annots [8 0 R 9 0 R] >>',
  8: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /DA (/Helv 12 Tf 0 g) /F 4 /P 4 0 R /Rect [60 600 400 625] >>',
  9: '<< /Type /Annot /Subtype /FileAttachment /Rect [300 700 320 720] /FS << /Type /Filespec /UF (budget.xlsx) /EF << /F 11 0 R >> >> >>',
  10: stream('The contract', '/Type /EmbeddedFile'),
  11: stream('The budget', '/Type /EmbeddedFile'),
  // So that pdf-compress can make it smaller.
  12: stream('Old '.repeat(5000)),
}, { lock: { revision: 4, user: 'secret', onlyFiles: true } });

const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'The files attached to this PDF are password protected. They will not be in the new file' });

/** What is done with the file before it is downloaded. */
const WORK: Record<string, (page: Page) => Promise<void>> = {
  'pdf-sign': (page) => page.getByRole('textbox', { name: 'name' }).fill('Maria'),
  'pdf-compress': (page) => expect(page.getByText('2 pages', { exact: true })).toBeVisible(),
};

for (const [tool, work] of Object.entries(WORK)) {
  test(`${tool} opens a PDF of which only the attached files are locked, and they are still in it, and still locked`, async ({ page, site }) => {
    await site.open(`/${tool}`, { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
    await site.drop(offer);
    await work(page);
    await expect(notice(page)).toHaveCount(0);
    const saved = await site.download(page.getByRole('button', { name: /^Download/ }));
    await expect(readPdf(saved)).rejects.toThrow('No password given');
    const { pages, attached } = await readPdf(saved, { password: 'secret' });
    expect(pages.map(({ text }) => text)).toEqual(['Offer', 'Maria Petrova']);
    expect(attached).toEqual({ 'contract.txt': 'The contract' });
  });
}

for (const tool of ['pdf-pages', 'pdf-redact']) {
  test(`${tool} opens a PDF of which only the attached files are locked, and says that they do not come along`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    await site.drop(offer);
    await expect(notice(page)).toBeInViewport();
    // There is nothing to choose about them.
    await expect(page.getByRole('checkbox', { name: 'Include in the new file' })).toHaveCount(0);
    if (tool === 'pdf-redact') await site.drag(page.getByRole('region', { name: 'Page 2', exact: true }), [50, 75], [210, 110], 595);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    const { pages, isLocked, attached } = await readPdf(saved);
    expect(pages[0]!.text).toBe('Offer');
    expect({ isLocked, attached }).toEqual({ isLocked: false, attached: {} });
    expect(saved).not.toHold('EmbeddedFile');
  });
}
