import { expect, pdf, rawPages, rawPdf, test } from '@jackofsome/e2e';

/** The way Acrobat locks a file for the owners of certain certificates. Nothing in this one really is locked, but nobody gets that far. */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['Contract']),
  6: `<< /Filter /Adobe.PubSec /SubFilter /adbe.pkcs7.s5 /V 4 /Length 128 /StmF /DefaultCryptFilter /StrF /DefaultCryptFilter
    /CF << /DefaultCryptFilter << /CFM /AESV2 /Length 16 /Recipients [<30>] >> >> >>`,
}, { trailer: '/Encrypt 6 0 R /ID [<30> <30>]' });

const REASON = 'This PDF is protected. Only certain people or programs can open it, and no password opens it here. If it opens for you in another program and its owner allows it, save a copy without this protection from there, or print it to PDF, and open the new file here.';

test.beforeEach(({ site }) => site.expectError(/Error: other-lock/));

for (const tool of ['pdf-sign', 'pdf-pages', 'pdf-compress', 'pdf-redact']) {
  test(`${tool} says of a PDF that it is locked for certain people, and the next file opens`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    await site.drop(contract);
    await expect(page.getByRole('alert')).toHaveText(tool === 'pdf-pages' ? `contract.pdf: ${REASON}` : REASON);
    // Nobody is asked for a password that would not help.
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await site.drop(await pdf('offer.pdf', ['Offer']));
    await expect(page.getByRole('button', { name: /^Download/ }).first()).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('one that is locked for certain people does not hold back the others', async ({ page, site }) => {
  const files = [await pdf('offer.pdf', ['Offer']), contract, await pdf('annex.pdf', ['Annex'])];
  await site.open('/pdf-pages');
  await site.drop(files);
  await expect(page.getByRole('alert')).toHaveText(`contract.pdf: ${REASON}`);
  await expect(page.getByRole('button', { name: /^Page \d\. / })).toHaveCount(2);

  await site.open('/pdf-compress');
  await site.drop(files);
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('contract.pdf').getByRole('alert')).toHaveText(REASON);
  await expect(row('annex.pdf')).toContainText('1 page');
  await expect(page.getByRole('alert')).toHaveCount(1);
});
