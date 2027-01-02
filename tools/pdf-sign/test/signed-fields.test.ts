// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { openPdf } from '../src/engine/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const SIGNATURE = '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> >>';
const place = (left: number) => `/Type /Annot /Subtype /Widget /P 4 0 R /F 4 /Rect [${left} 60 ${left + 200} 100]`;
const BUYER = `<< /FT /Sig /T (buyer) ${place(320)} >>`;

test.each<[string, string, Record<number, string>]>([
  ['in a field', '', { 8: `<< /FT /Sig /T (seller) /V 9 0 R ${place(60)} >>` }],
  ['in a field that is shown by a part of it', '', { 8: '<< /FT /Sig /T (seller) /V 9 0 R /Kids [11 0 R] >>', 11: `<< /Parent 8 0 R ${place(60)} >>` }],
  ['in no field, but as a whole', '/Perms << /DocMDP 9 0 R >>', { 8: '<< /FT /Tx /T (seller) /V (Maria) >>' }],
  ['in a field, and whose other field names itself as its parent', '', { 8: `<< /FT /Sig /T (seller) /V 9 0 R ${place(60)} >>`, 10: BUYER.replace('<<', '<< /Parent 10 0 R') }],
])('of a contract that the seller has signed %s, only the buyer is asked to sign', async (_, catalog, objects) => {
  const { bytes } = rawPdf('contract.pdf', {
    ...rawPages(['Contract'], `/Annots [${11 in objects ? 11 : 8} 0 R 10 0 R]`),
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R 10 0 R] /SigFlags 3 >> ${catalog} >>`,
    9: SIGNATURE, 10: BUYER, ...objects,
  });
  const { widgets, digitallySigned, close } = await openPdf(new File([bytes as Uint8Array<ArrayBuffer>], 'contract.pdf'));
  close();
  expect(digitallySigned).toBe(true);
  expect(widgets.map(({ label }) => label)).toEqual(['buyer']);
});
