import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream, type PDFPage } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { assemble, SourceError, type SourceData } from '../src/engine/assemble.ts';
import { movePages, turnPages, type Page, type Turn } from '../src/engine/pages.ts';

const n = PDFName.of;
const page = (source: string, index: number, turn: Turn = 0): Page => ({ id: `${source}${index}`, source, index, turn });
const pdf = (bytes: Uint8Array, password = ''): SourceData => ({ kind: 'pdf', bytes, password });

async function make(build: (doc: PDFDocument) => void | Promise<void>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await build(doc);
  return doc.save();
}
const withText = (doc: PDFDocument, ...texts: string[]): PDFPage[] =>
  texts.map((text) => {
    const added = doc.addPage([300, 400]);
    added.drawText(text, { x: 20, y: 200 });
    return added;
  });

async function texts(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}

/** Everything in the file, with the streams unpacked. */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return String(object);
    return `${object.dict} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}`;
  }).join('\n').toLowerCase();
}
const hex = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
const wide = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const contains = (haystack: string, text: string) => [text.toLowerCase(), hex(text), wide(text)].some((form) => haystack.includes(form));

test('pages from several files come out in the chosen order and rotation', async () => {
  const a = await make((doc) => void withText(doc, 'A1', 'A2', 'A3')[1]!.setRotation(degrees(270)));
  const b = await make((doc) => void withText(doc, 'B1', 'B2'));
  const result = await assemble(new Map([['a', pdf(a)], ['b', pdf(b)]]), [page('b', 1), page('a', 1, 180), page('a', 0, 90), page('b', 0)]);
  expect(await texts(result)).toEqual(['B2', 'A2', 'A1', 'B1']);
  const doc = await PDFDocument.load(result);
  expect(doc.getPages().map((added) => added.getRotation().angle)).toEqual([0, 90, 90, 0]);
});

test('nothing from a deleted page stays hidden in the file', async () => {
  const source = await make((doc) => {
    const [first, second] = withText(doc, 'KEEPTEXT', 'DELETEDTEXT') as [PDFPage, PDFPage];
    const form = doc.getForm();
    form.createTextField('form.name').addToPage(first);
    const secret = form.createTextField('form.secret');
    secret.setText('HIDDENVALUE');
    secret.addToPage(second);
    // Links are how pages usually hang on.
    first.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [second.ref, 'Fit'] })));
  });
  // The library's own copying, to show what this protects from.
  const naive = await PDFDocument.create();
  naive.addPage((await naive.copyPages(await PDFDocument.load(source), [0]))[0]!);
  expect(contains(await everything(await naive.save()), 'HIDDENVALUE')).toBe(true);

  const all = await everything(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
  expect(contains(all, 'KEEPTEXT')).toBe(true);
  for (const text of ['DELETEDTEXT', 'HIDDENVALUE', 'secret']) expect(contains(all, text)).toBe(false);
  expect(all.match(/\/type \/page\b(?!s)/g)).toHaveLength(1);
});

test('forms stay fillable, also when both files use the same field name', async () => {
  const form = (value: string) => make((doc) => {
    const field = doc.getForm().createTextField('person.name');
    field.setText(value);
    field.addToPage(doc.addPage());
  });
  const result = await assemble(new Map([['a', pdf(await form('Maria'))], ['b', pdf(await form('Ivan'))]]), [page('a', 0), page('b', 0)]);
  const loaded = (await PDFDocument.load(result)).getForm();
  expect(loaded.getFields().map((field) => field.getName())).toEqual(['person.name', 'person_2.name']);
  expect(loaded.getTextField('person_2.name').getText()).toBe('Ivan');
  loaded.getTextField('person.name').setText('New');
  await loaded.doc.save();
});

test('links follow their page, by reference and by name', async () => {
  const source = await make((doc) => {
    const [first, , third] = withText(doc, 'one', 'two', 'three') as [PDFPage, PDFPage, PDFPage];
    const link = (extra: object) => first.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], ...extra })));
    link({ Dest: [third.ref, 'Fit'] });
    link({ A: { S: 'GoTo', D: n('chapter') } });
    doc.catalog.set(n('Dests'), doc.context.obj({ chapter: { D: [third.ref, 'Fit'] } }));
  });
  const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 2), page('a', 0)]));
  const annots = doc.getPage(1).node.Annots()!;
  expect(annots.size()).toBe(2);
  for (let index = 0; index < 2; index++) {
    expect(annots.lookup(index, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(doc.getPage(0).ref);
  }
});

test('page size set on the parent is kept', async () => {
  const source = await make((doc) => {
    const [first] = withText(doc, 'x') as [PDFPage];
    first.node.delete(n('MediaBox'));
    first.node.Parent()!.set(n('MediaBox'), doc.context.obj([0, 0, 123, 456].map((value) => PDFNumber.of(value))));
  });
  const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
  expect(doc.getPage(0).getSize()).toEqual({ width: 123, height: 456 });
});

test('files with a password can be merged', async () => {
  const locked = await PDFDocument.create();
  withText(locked, 'LOCKED');
  locked.encrypt({ userPassword: 'abc', ownerPassword: 'abc' });
  const result = await assemble(new Map([['a', pdf(await locked.save(), 'abc')]]), [page('a', 0)]);
  expect(await texts(result)).toEqual(['LOCKED']);
});

test('layers that are off stay off', async () => {
  const source = await make((doc) => {
    withText(doc, 'x');
    const layer = doc.context.register(doc.context.obj({ Type: 'OCG', Name: n('hidden') }));
    doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
  });
  const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
  expect(doc.catalog.lookup(n('OCProperties'), PDFDict).lookup(n('D'), PDFDict).lookup(n('OFF'), PDFArray).size()).toBe(1);
});

test('a photo becomes an A4 page that fits it', async () => {
  // The smallest valid JPEG header is enough: only its size is read here.
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
  const result = await assemble(new Map([['i', { kind: 'image', bytes: jpeg, width: 20, height: 10 } as const]]), [page('i', 0, 90)]);
  const added = (await PDFDocument.load(result)).getPage(0);
  expect(added.getWidth()).toBeCloseTo(841.89);
  expect(added.getRotation().angle).toBe(90);
});

test('a broken file is named', async () => {
  const error = await assemble(new Map([['bad', pdf(new Uint8Array([1, 2, 3]))]]), [page('bad', 0)]).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(SourceError);
  expect((error as SourceError).source).toBe('bad');
});

test('moving and turning', () => {
  const pages = [0, 1, 2, 3].map((index) => page('a', index));
  const order = (list: Page[]) => list.map((item) => item.index).join('');
  expect(order(movePages(pages, new Set(['a0']), 4))).toBe('1230');
  expect(order(movePages(pages, new Set(['a3', 'a1']), 0))).toBe('1302');
  expect(movePages(pages, new Set(['a1']), 2)).toBe(pages);
  expect(turnPages([page('a', 0, 270)], new Set(['a0']))[0]!.turn).toBe(0);
});
