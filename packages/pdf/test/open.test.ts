import { PDFBool, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { openDocument, openFile } from '../src/open.ts';
import { load, save } from '../src/write.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** One page, locked with this password, or not locked at all. */
async function make(password?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  if (password !== undefined) doc.encrypt({ ownerPassword: 'owner', userPassword: password });
  return doc.save();
}

/** A file with this many pages, which says that it has `count` of them, or nothing at all. An export that goes wrong leaves one with none. */
async function counted(pages: number, count: number | null, change: (doc: PDFDocument) => void = () => {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let page = 0; page < pages; page++) doc.addPage([595, 842]);
  if (count === null) doc.catalog.Pages().delete(PDFName.of('Count'));
  else doc.catalog.Pages().set(PDFName.of('Count'), PDFNumber.of(count));
  change(doc);
  return doc.save({ addDefaultPage: false });
}

/** What pdf-lib makes of a locked file when nothing is swept after it: no reader takes it for locked, and pdf-lib does. */
async function unlocked(password: string): Promise<Uint8Array> {
  return (await PDFDocument.load(await make(password), { password })).save();
}

test.each([
  ['not locked', () => make(), '', null],
  ['not locked, and a password typed all the same', () => make(), 'secret', null],
  ['locked only against changes', () => make(''), '', ''],
  ['locked', () => make('secret'), 'secret', 'secret'],
  ['locked only against changes before', () => unlocked(''), '', null],
  ['locked before', () => unlocked('secret'), '', null],
])('a file that is %s: the password it gives back is the one to write it with', async (_, source, typed, password) => {
  const bytes = await source();
  const opened = await openDocument(bytes, typed);
  opened.close();
  expect(opened.password).toBe(password);

  const result = await save(await load(bytes, opened.password));
  expect((await PDFDocument.load(result)).getPageCount()).toBe(1);
});

test('a file that does not open says why', async () => {
  const locked = await make('secret');
  await expect(openDocument(locked)).rejects.toMatchObject({ reason: 'password' });
  await expect(openDocument(locked, 'guess')).rejects.toMatchObject({ reason: 'wrong-password' });
  await expect(openDocument(new TextEncoder().encode('Not a PDF at all'))).rejects.toMatchObject({ reason: 'invalid' });
});

test('a file is opened for what is in it, whatever it is called', async () => {
  const { doc, bytes, close } = await openFile(new File([(await make()) as Uint8Array<ArrayBuffer>], 'contract.docx'));
  close();
  expect(doc.numPages).toBe(1);
  // What is worked on is the file as it came.
  expect(bytes.length).toBeGreaterThan(0);

  // The start of a ZIP file with the folder in it that Word makes.
  const word = `PK\x03\x04${'\0'.repeat(22)}\x11\0\0\0word/document.xml`;
  for (const name of ['letter.docx', 'letter.pdf', 'letter']) {
    await expect(openFile(new File([word], name)), name).rejects.toMatchObject({ reason: 'word' });
  }
  await expect(openFile(new File(['Not a PDF at all'], 'notes.pdf'))).rejects.toMatchObject({ reason: 'invalid' });
  const locked = new File([(await make('secret')) as Uint8Array<ArrayBuffer>], 'contract.doc');
  await expect(openFile(locked)).rejects.toMatchObject({ reason: 'password' });
  (await openFile(locked, 'secret')).close();
});

test.each([0, -1, 1, 5, null])('a file without pages says so, whatever it gives as their number: %s', async (count) => {
  await expect(openDocument(await counted(0, count))).rejects.toMatchObject({ reason: 'no-pages' });
});

test('a file whose only page is missing is one without pages', async () => {
  const bytes = await counted(1, 1, (doc) => doc.context.delete(doc.getPage(0).ref));
  await expect(openDocument(bytes)).rejects.toMatchObject({ reason: 'no-pages' });
});

test('pages that the file does not count are not found', async () => {
  await expect(openDocument(await counted(2, 0))).rejects.toMatchObject({ reason: 'no-pages' });
});

test.each([1, 5, null])('a file with one page opens when it gives their number as: %s', async (count) => {
  const { doc, close } = await openDocument(await counted(1, count));
  close();
  expect(doc.numPages).toBe(1);
});

test('a locked file without pages asks for its password first', async () => {
  const bytes = await counted(0, 0, (doc) => doc.encrypt({ ownerPassword: 'owner', userPassword: 'secret' }));
  await expect(openDocument(bytes)).rejects.toMatchObject({ reason: 'password' });
  await expect(openDocument(bytes, 'guess')).rejects.toMatchObject({ reason: 'wrong-password' });
  await expect(openDocument(bytes, 'secret')).rejects.toMatchObject({ reason: 'no-pages' });
});

test('an XFA form is called one, and not a file without pages: the form draws its own', async () => {
  const template = '<subform name="form"><pageSet><pageArea><contentArea w="20cm" h="28cm"/><medium short="21cm" long="29.7cm"/></pageArea></pageSet></subform>';
  const bytes = await counted(0, 0, (doc) => {
    const form = doc.context.stream(`<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">${template}</template></xdp:xdp>`);
    doc.catalog.set(PDFName.of('NeedsRendering'), PDFBool.True);
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [], XFA: doc.context.register(form) }));
  });
  await expect(openDocument(bytes)).rejects.toMatchObject({ reason: 'xfa' });
});
