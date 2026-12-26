import { expect, rawPages, rawPdf, test } from '@jackofsome/e2e';

const place = (left: number) => `/FT /Sig /Type /Annot /Subtype /Widget /P 4 0 R /F 4 /Rect [${left} 600 ${left + 200} 640]`;
/** The seller has signed with a certificate, and the buyer has yet to sign. */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['Contract'], '/Annots [8 0 R 10 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R 10 0 R] /SigFlags 3 >> >>',
  8: `<< /T (seller) /V 9 0 R ${place(60)} >>`,
  9: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> >>',
  10: `<< /T (buyer) ${place(320)} >>`,
});

test('in a contract that one side has signed with a certificate, the other is still asked to sign', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(contract);
  await expect(page.getByRole('status').filter({ hasText: 'This file already has a digital signature.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign here' })).toHaveAccessibleName('Sign here: buyer');
});
