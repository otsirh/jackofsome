import { PDFDict, PDFName } from '@cantoo/pdf-lib';
import { load } from '@jackofsome/pdf/write';
import { expect, test } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { codec, run } from './helpers.ts';

/** A signature, as far as anybody asks here. */
const signature = (method: string) =>
  `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> /Reference [<< /Type /SigRef /TransformMethod /${method} >>] >>`;
/** A form with these signatures of its author, and so loosely packed that it gets smaller. */
const form = (permissions: string) => rawPdf('form.pdf', {
  ...rawPages(['Application']), 1: `<< /Type /Catalog /Pages 2 0 R /Perms << ${permissions} >> >>`, 5: stream('0 0 1 1 re f '.repeat(5000)), 8: signature('DocMDP'), 9: signature('UR3'),
}).bytes;

test('a file that was made smaller has no more rights in Adobe Reader that hold only for the file as it came', async () => {
  const { file, signed } = await run(form('/UR3 9 0 R'), 1000, codec().recode);
  expect((await load(file, null)).catalog.has(PDFName.of('Perms'))).toBe(false);
  // Nobody has signed it for the person to see.
  expect(signed).toBe(false);
});

test('it is known of a new file that its author had signed it, and that signature stays in there', async () => {
  const { file, signed } = await run(form('/DocMDP 8 0 R /UR3 9 0 R'), 1000, codec().recode);
  expect((await load(file, null)).catalog.lookup(PDFName.of('Perms'), PDFDict).keys().map(String)).toEqual(['/DocMDP']);
  expect(signed).toBe(true);
});
