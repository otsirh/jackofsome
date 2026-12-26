import { expect, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

/** Signed by its author as a whole. Nobody sees that on a page, and no field tells of it. */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['Contract']),
  1: '<< /Type /Catalog /Pages 2 0 R /Perms << /DocMDP 6 0 R >> >>',
  6: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 10] /Contents <30> /Reference [<< /Type /SigRef /TransformMethod /DocMDP >>] >>',
  // So that pdf-compress can make it smaller.
  7: stream('Old '.repeat(5000)),
});

const NO_LONGER = 'It is no longer valid in the new file';
const SAYS = {
  'pdf-sign': 'This file already has a digital signature. Changing the file makes that signature invalid.',
  'pdf-pages': `One of the files has a digital signature. ${NO_LONGER}`,
  'pdf-compress': `This file has a digital signature. ${NO_LONGER}`,
  'pdf-redact': `This file has a digital signature. ${NO_LONGER}`,
};

for (const [tool, says] of Object.entries(SAYS)) {
  test(`${tool} says that a signature does not hold for a new file, also if nobody sees it`, async ({ page, site }) => {
    await site.open(`/${tool}`, { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
    await site.drop(contract);
    await expect(page.getByRole('status').filter({ hasText: says })).toBeInViewport();
  });
}
