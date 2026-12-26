import { PDFDocument } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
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
