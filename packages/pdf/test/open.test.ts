import { PDFDocument } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { openDocument } from '../src/open.ts';
import { load, save } from '../src/write.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** One page, locked with this password, or not locked at all. */
async function make(password?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  if (password !== undefined) doc.encrypt({ ownerPassword: 'owner', userPassword: password });
  return doc.save();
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
