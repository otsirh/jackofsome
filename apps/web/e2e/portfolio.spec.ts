import { expect, pdf, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

/** The way Acrobat writes one: what it is about is attached, and the page is for readers that do not know that. */
const portfolio = rawPdf('offers.pdf', {
  ...rawPages(['For the best experience, open this PDF portfolio in Acrobat.']),
  1: '<< /Type /Catalog /Pages 2 0 R /Collection << /Type /Collection /View /T >> /Names << /EmbeddedFiles << /Names [(1) << /F (offer.pdf) /EF << /F 10 0 R >> >>] >> >> >>',
  10: stream('%PDF-1.7'),
});

const SAYS = 'This PDF is a portfolio: the documents in it are attached files, and this tool works only on its cover.';

/** The way the rights management of Microsoft does it: the document itself is attached as well, and only certain people can open it. */
const wrapper = rawPdf('contract.pdf', {
  ...rawPages(['This document is protected. To read it, open it in Adobe Reader.']),
  1: '<< /Type /Catalog /Pages 2 0 R /Collection << /Type /Collection /View /H >> /AF [9 0 R] /Names << /EmbeddedFiles << /Names [(1) 9 0 R] >> >> >>',
  9: '<< /Type /Filespec /UF (MicrosoftIRMServices Protected PDF.pdf) /EF << /F 10 0 R >> /AFRelationship /EncryptedPayload >>',
  10: stream('%PDF-1.7'),
});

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

  test(`${tool} says that the document itself is protected if it has only its cover`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    await site.drop(wrapper);
    await expect(page.getByRole('status').filter({ hasText: 'This PDF is only a cover. The document itself is inside it and protected' })).toBeInViewport();
    await expect(page.getByText(SAYS)).toHaveCount(0);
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
