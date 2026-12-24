import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFInvalidObject, PDFRawStream, PDFStream, PDFString, StandardFonts, type PDFRef } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { load } from '../src/engine/compress.ts';
import { sweep } from '../src/engine/sweep.ts';
import { codec, jpeg, make, n, page, run, scan, shownOn, texts } from './helpers.ts';

const A4: [number, number] = [595, 842];
const FULL = 'q 595 0 0 842 0 0 cm /Im0 Do Q';

test('what a page that was taken out left behind is not carried along', async () => {
  const source = await make((doc) => {
    scan(doc, 3);
    // The page goes, and its picture stays in the file with nothing pointing to it.
    doc.removePage(1);
  });
  expect(source.length).toBeGreaterThan(4_500_000);

  const { recode, calls } = codec();
  const result = await run(source, 3_100_000, recode);
  expect(result.size).toBeLessThan(3_010_000);
  // The limit is met without a pixel lost.
  expect(result).toMatchObject({ recoded: 0, failed: 0 });
  expect(calls).toEqual([]);
  for (const index of [0, 1]) expect((await shownOn(result.file, 'Im0', index)).contents).toEqual((await shownOn(source, 'Im0', index)).contents);
});

/** What a reader finds in a file besides its pages: asked of a reader that is not the library that wrote it. */
async function contentsOf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const info = (await doc.getMetadata()).info as Record<string, unknown>;
  const fields = ((await doc.getFieldObjects()) ?? new Map()) as Map<string, { value?: string }[]>;
  const attachments = ((await doc.getAttachments()) ?? new Map()) as Map<string, unknown>;
  const notes = (await (await doc.getPage(1)).getAnnotations()) as { subtype: string; url?: string }[];
  return {
    pages: doc.numPages,
    title: info.Title,
    author: info.Author,
    outline: (await doc.getOutline())?.map((item) => item.title),
    fields: [...fields].map(([name, parts]) => `${name}=${parts.map((part) => part.value ?? '').join('')}`),
    attachments: [...attachments.keys()],
    notes: notes.map((note) => `${note.subtype} ${note.url ?? ''}`.trim()).sort(),
  };
}

/** The bytes of the one file attached to a document, found the way the file itself lists it. */
async function attached(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const listed = doc.catalog.lookup(n('Names'), PDFDict).lookup(n('EmbeddedFiles'), PDFDict).lookup(n('Names'), PDFArray);
  const kept = listed.lookup(1, PDFDict).lookup(n('EF'), PDFDict).lookup(n('F'), PDFStream) as PDFRawStream;
  return Buffer.from(decodePDFRawStream(kept).decode()).toString();
}

test('everything the document still uses stays, whatever else goes', async () => {
  const source = await make(async (doc) => {
    const { context } = doc;
    doc.setTitle('Application form');
    doc.setAuthor('Somebody');
    const first = doc.addPage(A4);
    first.drawText('Filled in and signed', { x: 40, y: 780, font: await doc.embedFont(StandardFonts.Helvetica) });
    const field = doc.getForm().createTextField('name');
    field.setText('Maria');
    field.addToPage(first, { x: 40, y: 700, width: 200, height: 24 });
    first.node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [40, 650, 200, 670], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/form') },
    })));
    await doc.attach(new TextEncoder().encode('kept with the form'), 'note.txt', { mimeType: 'text/plain' });
    const [outline, chapter] = [context.nextRef(), context.nextRef()];
    context.assign(chapter, context.obj({ Title: PDFString.of('Chapter one'), Parent: outline, Dest: [first.ref, 'Fit'] }));
    context.assign(outline, context.obj({ Type: 'Outlines', First: chapter, Last: chapter, Count: 1 }));
    doc.catalog.set(n('Outlines'), outline);
    page(doc, A4, FULL, { Im0: jpeg(doc, 2480, 3508, 1_500_000) });
    // And something that nothing points to.
    context.register(PDFRawStream.of(context.obj({}), new Uint8Array(500_000).map((_, at) => (at * 7919) % 251)));
  });
  const before = await contentsOf(source);
  expect(before).toMatchObject({
    pages: 2, title: 'Application form', author: 'Somebody', outline: ['Chapter one'], fields: ['name=Maria'], attachments: ['note.txt'],
    notes: ['Link https://example.com/form', 'Widget'],
  });

  const result = await run(source, 300_000, codec().recode);
  expect(result.size).toBeLessThanOrEqual(300_000);
  expect(result.recoded).toBe(1);
  expect(await contentsOf(result.file)).toEqual(before);
  expect(await attached(result.file)).toBe('kept with the form');
  expect(await texts(result.file)).toEqual(['Filled in and signed', '']);
  // Smaller than the picture's share alone would make it: the bytes that nothing pointed to are gone.
  expect(result.rest).toBeLessThan(100_000);
});

test('an object that cannot be read still keeps what it points to', async () => {
  let [odd, kept, left]: (PDFRef | undefined)[] = [];
  const written = await make((doc) => {
    doc.addPage(A4);
    kept = doc.context.register(doc.context.obj({ Marker: 'KeptByTheUnreadable' }));
    left = doc.context.register(doc.context.obj({ Marker: 'PointedToByNothing' }));
    odd = doc.context.register(doc.context.obj({ Keeps: kept }));
    doc.catalog.set(n('Odd'), odd);
  });
  // Spoiled by hand, the way a careless program might have written it.
  const text = Buffer.from(written).toString('latin1');
  const pointer = `/Keeps ${kept!.objectNumber} 0 R`;
  expect(text).toContain(pointer);
  const doc = await load(Buffer.from(text.replace(pointer, `${pointer} /Spoiled ]]`), 'latin1'));
  expect(doc.context.lookup(odd!)).toBeInstanceOf(PDFInvalidObject);

  sweep(doc);
  expect(doc.context.lookup(odd!)).toBeInstanceOf(PDFInvalidObject);
  expect(String(doc.context.lookup(kept!))).toContain('KeptByTheUnreadable');
  expect(doc.context.lookup(left!)).toBeUndefined();
  expect(doc.getPageCount()).toBe(1);
});
