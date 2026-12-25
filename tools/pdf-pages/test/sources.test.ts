import { PDFDocument } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { readSource, type AskPassword } from '../src/sources.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// Node has nothing to open a picture with. This one says what a browser says of a file that is none.
vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')));

/** A file as the person adds it, with this many pages, and locked if there is a password. */
async function file(pages: number, password?: string): Promise<File> {
  const doc = await PDFDocument.create();
  for (let page = 0; page < pages; page++) doc.addPage([595, 842]);
  if (password !== undefined) doc.encrypt({ ownerPassword: 'owner', userPassword: password });
  return new File([new Uint8Array(await doc.save({ addDefaultPage: false }))], 'export.pdf', { type: 'application/pdf' });
}

test('a file without pages is turned down with the reason, and not with a question for a password', async () => {
  const ask = vi.fn<AskPassword>(async () => null);
  await expect(readSource(await file(0), ask)).rejects.toMatchObject({ reason: 'no-pages' });
  expect(ask).not.toHaveBeenCalled();
});

test('a locked file is asked about until its password is right, and only then turned down for having no pages', async () => {
  const typed = ['guess', 'secret'];
  const ask = vi.fn<AskPassword>(async () => typed.shift() ?? null);
  await expect(readSource(await file(0, 'secret'), ask)).rejects.toMatchObject({ reason: 'no-pages' });
  expect(ask.mock.calls).toEqual([['export.pdf', false], ['export.pdf', true]]);
});

test('a locked file is added with all of its pages once the password is right', async () => {
  const source = await readSource(await file(3, 'secret'), async () => 'secret');
  source!.close();
  expect(source).toMatchObject({ name: 'export.pdf', kind: 'pdf', pageCount: 3, data: { password: 'secret' } });
});

test('a file is taken for what it is, and not for what it is called', async () => {
  const add = (name: string, ...content: BlobPart[]) => readSource(new File(content, name), async () => null);
  const source = await add('contract.docx', await file(2));
  source!.close();
  expect(source).toMatchObject({ name: 'contract.docx', kind: 'pdf', pageCount: 2 });
  // Pictures open only in a browser. That one was tried is enough here.
  await expect(add('scan.pdf', Uint8Array.of(0x89), 'PNG\r\n')).rejects.toMatchObject({ reason: 'image' });
  await expect(add('letter.pdf', 'PK\x03\x04', new Uint8Array(26), 'word/document.xml')).rejects.toMatchObject({ reason: 'word' });
});
