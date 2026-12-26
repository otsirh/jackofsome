import { expect, pdf, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

/** The way Acrobat writes one: what it is about is attached, and the page is for readers that do not know that. */
const portfolio = rawPdf('offers.pdf', {
  ...rawPages(['For the best experience, open this PDF portfolio in Acrobat.']),
  1: '<< /Type /Catalog /Pages 2 0 R /Collection << /Type /Collection /View /T >> /Names << /EmbeddedFiles << /Names [(1) << /F (offer.pdf) /EF << /F 10 0 R >> >>] >> >> >>',
  10: stream('%PDF-1.7'),
});

const SAYS = 'This PDF is a portfolio: the documents in it are attached files, and this tool works only on its cover.';

for (const tool of ['pdf-sign', 'pdf-pages', 'pdf-compress', 'pdf-redact']) {
  test(`${tool} says that it has only the cover of a portfolio`, async ({ page, site }) => {
    // A screen reader reads it out as well.
    const notice = page.getByRole('status').filter({ hasText: SAYS });
    await site.open(`/${tool}`);
    await site.drop(portfolio);
    await expect(notice).toBeInViewport();

    await site.open(`/${tool}`);
    await site.drop(await pdf('offer.pdf', ['Offer']));
    await expect(page.getByRole('button', { name: /^Download/ }).first()).toBeVisible();
    await expect(notice).toBeHidden();
  });
}

test('among several files pdf-compress says which one is a portfolio', async ({ page, site }) => {
  await site.open('/pdf-compress');
  await site.drop([await pdf('contract.pdf', ['Contract']), portfolio]);
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('offers.pdf')).toContainText(SAYS);
  await expect(row('contract.pdf')).toContainText('1 page');
  await expect(row('contract.pdf')).not.toContainText(SAYS);
});
