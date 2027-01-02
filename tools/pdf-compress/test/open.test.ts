import { PDFDocument } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { gone } from '../../../packages/kit/test/gone.ts';
import { check } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

test('the file is worked on as it was when it was opened, wherever it is by then', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const bytes = new Uint8Array(await doc.save());
  const file = new File([bytes], 'contract.pdf', { type: 'application/pdf' });
  const { file: kept } = await check(file, '');
  Object.assign(file, gone('contract.pdf'));

  expect([kept.name, kept.size]).toEqual(['contract.pdf', bytes.length]);
  expect(new Uint8Array(await kept.arrayBuffer())).toEqual(bytes);
});

test('a file whose form had to be mended counts with the size that it came with', async () => {
  const { bytes } = rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [4 0 R] >>',
    4: '<< /Type /Annot /Subtype /Widget /FT /Tx /T null /V (Maria) /Rect [60 600 260 620] >>',
  });
  const { file: mended, size } = await check(new File([new Uint8Array(bytes)], 'form.pdf'), '');

  expect(mended.size).not.toBe(bytes.length);
  expect(size).toBe(bytes.length);
});
