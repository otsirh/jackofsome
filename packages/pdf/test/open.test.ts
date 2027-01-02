import { PDFBool, PDFDocument, PDFName, PDFNumber } from '@cantoo/pdf-lib';
import { FileError, LoadError } from '@jackofsome/kit';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import './ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { filesOf, read } from '../../kit/test/code.ts';
import { gone } from '../../kit/test/gone.ts';
import { checkSaving, openDocument, OpenError, openFile, openPlainly, orTooLarge, whyNotOpened } from '../src/open.ts';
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

/** A file with three pages, and this object where the second one should be. It comes last in the file, so it may also break off. */
function withSecondPage(object: string): Uint8Array {
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>';
  let file = '%PDF-1.7\n';
  const entry = (place: number) => `${String(place).padStart(10, '0')} 00000 n \n`;
  const entries = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 5 0 R 4 0 R] /Count 3 >>', page, page].map((content, index) => {
    const place = file.length;
    file += `${index + 1} 0 obj\n${content}\nendobj\n`;
    return entry(place);
  });
  const rest = (last: number) => `xref\n0 6\n0000000000 65535 f \n${entries.join('')}${entry(last)}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
  return new TextEncoder().encode(file + rest(file.length + rest(0).length) + object);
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

test.each([
  ['before anything is asked of the worker', Promise, 'withResolvers'],
  ['in the worker', DataView.prototype, 'getInt32'],
])('a file is not called damaged when a function is missing: %s', async (_, place, name) => {
  const bytes = await make();
  const own = Object.getOwnPropertyDescriptor(place, name)!;
  Reflect.deleteProperty(place, name);
  const error = (await openDocument(bytes).catch((error: unknown) => error)) as Error;
  Object.defineProperty(place, name, own);
  expect(String(error.cause ?? error)).toContain(name);
  expect(whyNotOpened(error)).toBe('browser');
});

test('neither the file nor the browser is blamed for a file of the site that did not come', () => {
  expect(whyNotOpened(new LoadError('offline', async () => {}, { cause: new TypeError('Failed to fetch') }))).toBe('missing');
});

test('what is a folder on the disk is not the fault of the browser', async () => {
  expect(whyNotOpened(new FileError('folder'))).toBe('folder');
  // Many a document of Pages is one, and only Safari can read it. In any browser it is another kind of file.
  const letter = new File([], 'letter.pages');
  letter.arrayBuffer = () => Promise.reject(new DOMException('', 'NotFoundError'));
  expect(whyNotOpened(await openFile(letter).catch((error: unknown) => error))).toBe('invalid');
});

test.each([
  ['FormatError', '5 0 obj\nnull\nendobj\n'],
  ['XRefEntryException', '5\v0 obj\nnull\nendobj\n'],
  ['ParserEOFException', '5 0 obj\n<< /Type /Page'],
])('a page that is damaged is the fault of the file, also when the file is open by then: %s', async (kind, page) => {
  // Opened as it is. Otherwise such a page is left out.
  const { doc, close } = await openPlainly(withSecondPage(page), null, {});
  const error: unknown = await doc.getPage(2).catch((error: unknown) => error);
  close();
  expect(error).toMatchObject({ details: expect.stringContaining(kind) });
  expect(whyNotOpened(error)).toBe('invalid');
});

test.each([
  ['it is damaged', new Error('Failed to parse PDF document (line:3 col:0 offset=42): No PDF header found'), 'invalid'],
  ['pdf-lib trips over what is in it', new TypeError('this.catalog.Pages is not a function'), 'invalid'],
  // Printing a sound file anew would not help against this.
  ['Chromium has no room for it', new RangeError('Array buffer allocation failed'), 'browser'],
  ['Safari has no room for it', new RangeError('Out of memory'), 'browser'],
])('whose fault it is that a file cannot be saved: %s', async (_, cause, reason) => {
  const loading = vi.spyOn(PDFDocument, 'load').mockRejectedValue(cause);
  const error: unknown = await checkSaving(await make(), null, []).catch((error: unknown) => error);
  loading.mockRestore();
  expect(error).toMatchObject({ reason, cause });
});

test.each([
  ['it is a small one, and another browser may do better', 1e8, 'browser'],
  ['it is a large one, and its size is why', 1e9, 'noRoom'],
])('if there is no room for a file, that is what is said, and not that it is damaged: %s', async (_, length, reason) => {
  const cause = new RangeError('Array buffer allocation failed');
  const shown = Object.defineProperties(await make(), { length: { value: length }, slice: { value: () => { throw cause; } } });
  expect(whyNotOpened(await openDocument(shown).catch((error: unknown) => error))).toBe(reason);

  const loading = vi.spyOn(PDFDocument, 'load').mockRejectedValue(cause);
  const error: unknown = await checkSaving(Object.defineProperty(await make(), 'length', { value: length }), null, []).catch((error: unknown) => error);
  loading.mockRestore();
  expect(whyNotOpened(error)).toBe(reason);
});

test('what fails once a large file is open is about its size too, if nothing else is known', () => {
  // As Firefox says it of a copy of 2.4 GB. It had opened the file, and the page advised to update the browser.
  const error = new TypeError("File constructor: ArrayBufferView branch can't be an ArrayBuffer or an ArrayBufferView larger than 2 GB");
  expect([1e6, 2.4e9].map((size) => whyNotOpened(orTooLarge(error, size)))).toEqual(['browser', 'noRoom']);
  const known = [new OpenError('xfa'), new LoadError('offline', async () => {})];
  expect(known.map((error) => orTooLarge(error, 2.4e9))).toEqual(known);

  const opening = filesOf('tools/*/src/**/*.ts').filter((path) => /\bopen(File|Document)\(.*(typed|original)/.test(read(path)));
  expect(opening).toHaveLength(4);
  expect(opening.filter((path) => !read(path).includes('orTooLarge(error, bytes.length)'))).toEqual([]);
});

test('a large file that is damaged is not too large', async () => {
  const torn = Object.defineProperty(new TextEncoder().encode('%PDF-1.7\n1 0 obj'), 'length', { value: 1e9 });
  await expect(openDocument(torn)).rejects.toMatchObject({ reason: 'invalid' });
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

test('a file that cannot be read any more is not called damaged', async () => {
  expect(whyNotOpened(await openFile(gone('contract.pdf')).catch((error: unknown) => error))).toBe('unreadable');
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
