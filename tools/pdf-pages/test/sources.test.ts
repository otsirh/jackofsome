import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { changedPages } from '@jackofsome/pdf/changed';
import { describe, expect, test, vi } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { chosen, gone } from '../../../packages/kit/test/gone.ts';
import { attachedInEveryWay, EVERY_WAY } from '../../../packages/pdf/test/attached.ts';
import { damaged, lacking, overlooked, repeated, turnedDown, unwritable, written } from '../../../packages/pdf/test/damaged.ts';
import { versions } from '../../../packages/pdf/test/versions.ts';
import { assemble, type SourceData } from '../src/engine/assemble.ts';
import { FewOpen } from '../src/fewOpen.ts';
import { readSource, type AskPassword } from '../src/sources.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// Node has nothing to open a picture with. This one says what a browser says of a file that is none.
vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')));

/** Nobody gives a file up here. */
const read = (file: File, askPassword: AskPassword) => readSource(file, askPassword, new FewOpen(1), new AbortController().signal);

/** A file as the person adds it, with this many pages, and locked if there is a password. */
async function file(pages: number, password?: string): Promise<File> {
  const doc = await PDFDocument.create();
  for (let page = 0; page < pages; page++) doc.addPage([595, 842]);
  if (password !== undefined) doc.encrypt({ ownerPassword: 'owner', userPassword: password });
  return new File([new Uint8Array(await doc.save({ addDefaultPage: false }))], 'export.pdf', { type: 'application/pdf' });
}

test('a file without pages is turned down with the reason, and not with a question for a password', async () => {
  const ask = vi.fn<AskPassword>(async () => null);
  await expect(read(await file(0), ask)).rejects.toMatchObject({ reason: 'no-pages' });
  expect(ask).not.toHaveBeenCalled();
});

test('a locked file is asked about until its password is right, and only then turned down for having no pages', async () => {
  const typed = ['guess', 'secret'];
  const ask = vi.fn<AskPassword>(async () => typed.shift() ?? null);
  await expect(read(await file(0, 'secret'), ask)).rejects.toMatchObject({ reason: 'no-pages' });
  expect(ask.mock.calls).toEqual([['export.pdf', false], ['export.pdf', true]]);
});

test('a locked file is added with all of its pages once the password is right', async () => {
  const source = await read(await file(3, 'secret'), async () => 'secret');
  source!.close();
  expect(source).toMatchObject({ name: 'export.pdf', kind: 'pdf', pageCount: 3, data: { password: 'secret' } });
});

test('a file that cannot be read any more is not called damaged, whenever it went away', async () => {
  const ask = async () => null;
  for (const name of ['export.pdf', 'photo.jpg', 'scan']) await expect(read(gone(name), ask), name).rejects.toMatchObject({ reason: 'unreadable' });

  // It could still be seen that this one is a photo.
  const found = [Uint8Array.from({ length: 5000 }, (_, index) => [0xff, 0xd8, 0xff][index] ?? 0).buffer];
  const photo = chosen('photo.jpg', async () => found.pop() ?? Promise.reject(new DOMException('', 'NotFoundError')));
  await expect(read(photo, ask)).rejects.toMatchObject({ reason: 'unreadable' });
});

test('a file is taken for what it is, and not for what it is called', async () => {
  const add = (name: string, ...content: BlobPart[]) => read(new File(content, name), async () => null);
  const source = await add('contract.docx', await file(2));
  source!.close();
  expect(source).toMatchObject({ name: 'contract.docx', kind: 'pdf', pageCount: 2 });
  // Pictures open only in a browser. That one was tried is enough here.
  await expect(add('scan.pdf', Uint8Array.of(0x89), 'PNG\r\n')).rejects.toMatchObject({ reason: 'image' });
  await expect(add('letter.pdf', 'PK\x03\x04', new Uint8Array(26), 'word/document.xml')).rejects.toMatchObject({ reason: 'word' });
  // A document of Pages may be a folder on the disk, which most browsers do not read.
  const letter = new File([], 'letter.pages');
  letter.arrayBuffer = () => Promise.reject(new DOMException('', 'NotFoundError'));
  await expect(read(letter, async () => null)).rejects.toMatchObject({ reason: 'invalid' });
});

describe('what is attached to a file', () => {
  const add = async (bytes: Uint8Array, typed: string | null = null) => {
    const source = await read(new File([new Uint8Array(bytes)], 'invoice.pdf', { type: 'application/pdf' }), async () => typed);
    source!.close();
    return source;
  };
  const attached = '/Names << /EmbeddedFiles << /Names [(1) << /F (factur-x.xml) /EF << /F 10 0 R >> >>] >> >>';

  test('is known by name as soon as it is open', async () => {
    const names = Object.keys(EVERY_WAY);
    expect(await add(attachedInEveryWay())).toMatchObject({ attached: names, cover: null });
    expect(await add(attachedInEveryWay({ lock: { revision: 4, user: 'secret' } }), 'secret')).toMatchObject({ attached: names });
    expect(await add(written())).toMatchObject({ attached: [], cover: null });
  });

  test('is said to stay behind, and not offered, if it is locked apart from the rest', async () => {
    const lock = { revision: 4, user: 'secret' } as const;
    expect(await add(attachedInEveryWay({ lock: { ...lock, onlyFiles: true } }))).toMatchObject({ attached: [], hasLockedFiles: true, data: { password: '' } });
    expect(await add(attachedInEveryWay({ lock }), 'secret')).toMatchObject({ hasLockedFiles: false });
    expect(await add(written())).toMatchObject({ hasLockedFiles: false });
  });

  test('is known also if one of the pages cannot be shown', async () => {
    // It is there, but nobody can read how large it is.
    const file = written({ 1: `<< /Type /Catalog /Pages 2 0 R ${attached} >>`, 4: '<< /Type /Page /Parent 2 0 R /MediaBox 11 0 R /Contents 7 0 R >>', 10: stream('<xml/>'), 11: ')' });
    expect(await add(file)).toMatchObject({ pageCount: 3, attached: ['factur-x.xml'], lacksPages: false, data: { pages: undefined } });
  });

  test('is all that a portfolio is about', async () => {
    const portfolio = (view: string) => written({ 1: `<< /Type /Catalog /Pages 2 0 R ${attached} /Collection ${view} >>`, 10: stream('<xml/>') });
    expect(await add(portfolio('<< /View /T >>'))).toMatchObject({ attached: ['factur-x.xml'], cover: 'portfolio' });
    expect(await add(portfolio('null'))).toMatchObject({ cover: null });
  });
});

describe('a damaged file', () => {
  const add = async (bytes: Uint8Array) => {
    const source = await read(new File([new Uint8Array(bytes)], 'damaged.pdf', { type: 'application/pdf' }), async () => null);
    source!.close();
    return source!;
  };
  const assembled = (source: Awaited<ReturnType<typeof add>>, pages: number[]) =>
    assemble(new Map([['a', source.data]]), pages.map((index) => ({ id: `${index}`, source: 'a', index, turn: 0 })));
  /** What the pages of the new file say, when it is made of these pages of this one. */
  const made = async (source: Awaited<ReturnType<typeof add>>, pages: number[]) => {
    const doc = await getDocument({ data: await assembled(source, pages), verbosity: 0 }).promise;
    return Promise.all(pages.map(async (_, index) => {
      const { items } = await (await doc.getPage(index + 1)).getTextContent();
      return items.map((item) => ('str' in item ? item.str : '')).join('');
    }));
  };

  test.each([...damaged, ...versions, repeated, ...lacking, ...overlooked])('that opens is also saved, with its pages in the order they are given: %s', async (_, file, shown) => {
    const source = await add(file);
    expect(source.pageCount).toBe(shown.length);
    // Every one of them can be shown.
    expect(source.data).toHaveProperty('pages.length', shown.length);
    expect(await made(source, [...shown.keys()].reverse())).toEqual(shown.toReversed());
    // And they look as they did. That can only be compared where each has the same place.
    expect(await changedPages(source.data as Extract<SourceData, { kind: 'pdf' }>, await assembled(source, [...shown.keys()]), [...shown.keys()])).toEqual([]);
  });

  test.each([['', turnedDown], [' with all the pages that are shown', unwritable]])('that cannot be saved%s is not added, so that nobody works on it in vain', async (_, file) => {
    await expect(add(file)).rejects.toMatchObject({ reason: 'invalid' });
  });

  test('with a page missing is added all the same: the others can be taken from it', async () => {
    const source = await add(written({ 2: '<< /Type /Pages /Kids [3 0 R 11 0 R 5 0 R] /Count 3 >>' }));
    expect(source).toMatchObject({ pageCount: 2, lacksPages: true });
    expect(await made(source, [0])).toEqual(['First']);
  });
});
