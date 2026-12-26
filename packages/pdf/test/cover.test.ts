// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { coverOf } from '../src/cover.ts';
import { checkSaving, openDocument } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const NAME = '(MicrosoftIRMServices Protected PDF.pdf)';
/** The document itself in a file that only wraps it, the way the standard says (ISO 32000-2, 7.6.7) and Microsoft does it. */
const PAYLOAD = `<< /Type /Filespec /F ${NAME} /UF ${NAME} /EF << /F 10 0 R >> /AFRelationship /EncryptedPayload
  /EP << /Type /EncryptedPayload /Subtype /MicrosoftIRMServices /Version (2) >> >>`;
const OFFER = '<< /Type /Filespec /F (offer.pdf) /EF << /F 10 0 R >> /AFRelationship /Data >>';
const listed = (file: string) => `/Names << /EmbeddedFiles << /Names [(1) ${file}] >> >>`;

test.each([
  ['a protected document', `/Collection << /Type /Collection /View /H /D ${NAME} >> /AF [9 0 R] ${listed('9 0 R')}`, PAYLOAD, 'wrapper'],
  ['a protected document that is only listed', `/Collection << /View /H >> ${listed('9 0 R')}`, PAYLOAD, 'wrapper'],
  ['a protected document that is only a part of the file', '/Collection << /View /H >> /AF [9 0 R]', PAYLOAD, 'wrapper'],
  ['offers', `/Collection << /Type /Collection /View /T >> ${listed('9 0 R')}`, OFFER, 'portfolio'],
  ['nothing', '/Collection << /Type /Collection >>', OFFER, 'portfolio'],
  // What is attached to an ordinary document is not what it is about.
  ['none of the files that are attached to it', `/AF [9 0 R] ${listed('9 0 R')}`, OFFER, null],
])('the page of a file is the cover of %s', async (_, catalog, file, cover) => {
  const { bytes } = rawPdf('contract.pdf', { ...rawPages(['Cover']), 1: `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, 9: file, 10: stream('%PDF-1.7') });
  const { doc, password, close } = await openDocument(bytes);
  expect(await coverOf(doc, () => checkSaving(bytes, password))).toBe(cover);
  close();
});
