// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { expect, test, vi } from 'vitest';
import { readPdf } from '../../e2e/src/readPdf.ts';
import { rawPages, rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { attachedTo, lockedFiles } from '../src/copy/attached.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { checkSaving, openDocument } from '../src/open.ts';
import { save } from '../src/write.ts';
import { attachedInEveryWay, EVERY_WAY, listedIn } from './attached.ts';

// Acrobat can lock nothing of a PDF but the files that are attached to it. Everybody can open the pages then.

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const n = PDFName.of;

/** The document as the tools have it, once the file is open and nobody was asked for a password. */
async function opened(bytes: Uint8Array): Promise<PDFDocument> {
  const { password, close } = await openDocument(bytes);
  close();
  return checkSaving(bytes, password);
}

/** A page with the mark of a budget on it, and a contract that is attached to the document. Only the two files are locked. */
const withTwo = (budget: Stream, contract: Stream, { revision = 4, more = {} }: { revision?: 4 | 5; more?: Record<number, Stream> } = {}) => rawPdf('offer.pdf', {
  ...rawPages(['Offer'], '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [300 700 320 720] /Contents (See the budget) /FS << /Type /Filespec /UF (budget.xlsx) /EF << /F 20 0 R >> >> >>]'),
  1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(1) << /F (contract.txt) /EF << /F 21 0 R >> >>] >> >> >>',
  20: budget,
  21: contract,
  ...more,
}, { lock: { revision, user: 'secret', onlyFiles: true } }).bytes;

test.each([4, 5] as const)('a file of which only the attached files are locked is written anew, and they still open with their password (revision %i)', async (revision) => {
  const saved = await save(await opened(attachedInEveryWay({ lock: { revision, user: 'secret', onlyFiles: true } })));
  await expect(listedIn(saved)).rejects.toThrow('No password given');
  expect(await readPdf({ bytes: saved }, { password: 'secret' })).toMatchObject({ pages: [{ text: 'Invoice' }], attached: EVERY_WAY });
  // Nearly every program writes the lock as an object of its own, so that is what every reader knows.
  expect(Buffer.from(saved).toString('latin1')).toMatch(/\/Encrypt \d+ 0 R/);
  // And so it is with the new one.
  await expect(opened(saved)).resolves.toBeInstanceOf(PDFDocument);
});

test('so is one whose attached files say themselves how they are locked, as iText writes them', async () => {
  const contract = stream(deflateSync('The contract'), '/Type /EmbeddedFile /Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /StdCF >> null]');
  const saved = await save(await opened(withTwo(stream('The budget', '/Type /EmbeddedFile'), contract)));
  expect(await readPdf({ bytes: saved }, { password: 'secret' })).toMatchObject({ pages: [{ text: 'Offer' }], attached: { 'contract.txt': 'The contract' } });
});

test('if their password is empty they are unlocked with all the rest', async () => {
  const doc = await opened(attachedInEveryWay({ lock: { revision: 4, user: '', onlyFiles: true } }));
  expect(lockedFiles(doc).size).toBe(0);
  const { isLocked, attached } = await readPdf({ bytes: await save(doc) });
  expect({ isLocked, attached }).toEqual({ isLocked: false, attached: EVERY_WAY });
});

test('a locked one is known by what leads to it, or by what it says that it is, and nobody takes it out of the document', async () => {
  const doc = await opened(withTwo(stream('one'), stream('two'), { more: { 22: stream('three', '/Type /EmbeddedFile'), 23: stream('no file') } }));
  const locked = lockedFiles(doc);
  expect(doc.context.enumerateIndirectObjects().flatMap(([ref, object]) => (locked.has(object) ? [ref.objectNumber] : []))).toEqual([20, 21, 22]);
  expect(attachedTo(doc)).toEqual([]);
  expect(lockedFiles(await opened(attachedInEveryWay())).size).toBe(0);
});

test.each([4, 5] as const)('it does not come along with the page that it is on, for nobody could open it there (revision %i)', async (revision) => {
  const doc = await opened(withTwo(stream('The budget', '/Type /EmbeddedFile'), stream('The contract', '/Type /EmbeddedFile'), { revision }));
  const locked = [...lockedFiles(doc)].map((file) => Buffer.from((file as PDFRawStream).contents).toString('latin1'));
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  for (const page of copier.copy(doc, [0])) result.addPage(page);
  copier.finish();
  const saved = await save(result);

  const { pages, isLocked } = await readPdf({ bytes: saved });
  expect({ text: pages[0]!.text, isLocked }).toEqual({ text: 'Offer', isLocked: false });
  for (const content of locked) expect(Buffer.from(saved).toString('latin1')).not.toContain(content);
  // The mark stays, with what somebody has written there.
  const note = (await PDFDocument.load(saved)).getPage(0).node.lookup(n('Annots'), PDFArray).lookup(0, PDFDict);
  expect(String(note.get(n('Contents')))).toBe('(See the budget)');
  expect(String(note.lookup(n('FS'), PDFDict)).replace(/\s+/g, ' ')).toBe('<< /Type /Filespec /UF (budget.xlsx) >>');
});
