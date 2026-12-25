import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFPage, PDFRawStream, PDFStream, PDFString, decodePDFRawStream,
  type PDFContext, type PDFObject,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { PageCopier } from '../src/copy/pages.ts';

// What the copying does for whole pages is tested where it is used the most: tools/pdf-pages/test/assemble.test.ts.

const n = PDFName.of;

async function make(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  build(doc);
  return PDFDocument.load(await doc.save());
}

/** A page with content written by hand. */
function drawn(doc: PDFDocument, content: string, resources: PDFObject = doc.context.obj({})): PDFPage {
  const added = doc.addPage([300, 400]);
  added.node.set(n('Contents'), doc.context.register(doc.context.flateStream(content)));
  added.node.set(n('Resources'), resources);
  return added;
}
const drawing = (doc: PDFDocument, content: string, extra: Parameters<PDFContext['stream']>[1] = {}) =>
  doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], ...extra }));
const annotate = (page: PDFPage, annotation: Parameters<PDFContext['stream']>[1]) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], ...annotation })));

/** A new file with only these pages of the document, and everything in it, with the streams unpacked. */
async function keep(doc: PDFDocument, indexes: number[], standIn?: (result: PDFDocument) => Map<number, PDFPage>) {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const standIns = standIn?.(result) ?? new Map<number, PDFPage>();
  const copies = copier.copy(doc, indexes, standIns);
  for (let index = 0; index < doc.getPageCount(); index++) {
    const page = standIns.get(index) ?? copies[indexes.indexOf(index)];
    if (page) result.addPage(page);
  }
  copier.finish();
  const saved = await PDFDocument.load(await result.save());
  const all = saved.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return String(object);
    return `${object.dict} ${Buffer.from(unpacked(object)).toString('latin1')}`;
  }).join('\n').toLowerCase();
  return { saved, all, unread: copier.unread.map((page) => copies.indexOf(page)) };
}
function unpacked(stream: PDFRawStream): Uint8Array {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return stream.contents;
  }
}
/** Whether the text is there, as plain letters or in either of the ways a PDF spells them out. */
function has(all: string, text: string): boolean {
  const codes = (digits: number) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(digits, '0')).join('');
  return [text.toLowerCase(), codes(2), codes(4)].some((form) => all.includes(form));
}

test('a button cannot bring along a field of a page that was left out', async () => {
  const source = await make((doc) => {
    const [first, second] = [doc.addPage(), doc.addPage()];
    const form = doc.getForm();
    const kept = form.createTextField('kept');
    kept.setText('KEPTVALUE');
    kept.addToPage(first);
    const secret = form.createTextField('secret');
    secret.setText('HIDDENVALUE');
    secret.addToPage(second);
    // As a button that clears or sends the fields it names. The fields are named by reference.
    annotate(first, { Subtype: 'Link', A: { S: 'ResetForm', Fields: [kept.ref, secret.ref] } });
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEPTVALUE')).toBe(true);
  expect(has(all, 'HIDDENVALUE')).toBe(false);
  const fields = saved.getPage(0).node.Annots()!.lookup(1, PDFDict).lookup(n('A'), PDFDict).lookup(n('Fields'), PDFArray);
  expect(fields.lookup(0)).toBe(saved.getForm().getTextField('kept').acroField.dict);
  expect(fields.get(1)).toBe(PDFNull);
});

test('a drawing does not carry what only other pages draw from a list they all share', async () => {
  // As when a program wraps each page of a file in a drawing and gives them all the one list of that file.
  const source = await make((doc) => {
    const shared = doc.context.register(doc.context.obj({ XObject: { Kept: drawing(doc, '% KEEPDRAWING'), Gone: drawing(doc, '% SECRETDRAWING') } }));
    const wrapped = (content: string) => doc.context.obj({ XObject: { Page: drawing(doc, content, { Resources: shared }) } });
    drawn(doc, '/Page Do', wrapped('/Kept Do'));
    drawn(doc, '/Page Do', wrapped('/Gone Do'));
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEEPDRAWING')).toBe(true);
  expect(has(all, 'SECRETDRAWING')).toBe(false);
  const wrapper = saved.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Page'), PDFStream);
  expect(wrapper.dict.lookup(n('Resources'), PDFDict).lookup(n('XObject'), PDFDict).keys()).toEqual([n('Kept')]);
});

test('a drawing that two kept pages show keeps what it draws for both', async () => {
  const source = await make((doc) => {
    const logo = drawing(doc, '/Mark Do', { Resources: { XObject: { Mark: drawing(doc, '% LOGOMARK'), Spare: drawing(doc, '% SPAREDRAWING') } } });
    drawn(doc, '/Logo Do /Own Do', doc.context.obj({ XObject: { Logo: logo, Own: drawing(doc, '% FIRSTOWN') } }));
    drawn(doc, '/Logo Do', doc.context.obj({ XObject: { Logo: logo } }));
  });
  const { saved, all } = await keep(source, [0, 1]);
  for (const text of ['LOGOMARK', 'FIRSTOWN']) expect(has(all, text)).toBe(true);
  expect(has(all, 'SPAREDRAWING')).toBe(false);
  const logoOf = (index: number) => saved.getPage(index).node.Resources()!.lookup(n('XObject'), PDFDict).get(n('Logo'));
  expect(logoOf(0)).toBe(logoOf(1));
});

test('the structure for screen readers stays behind, also when an action points into it', async () => {
  const source = await make((doc) => {
    const [first] = [doc.addPage(), doc.addPage()];
    const element = doc.context.register(doc.context.obj({ Type: 'StructElem', S: 'P', ActualText: PDFString.of('SECRETTEXT') }));
    annotate(first!, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.com/KEPTADDRESS'), Next: { S: 'GoTo', SD: [element, 'Fit'] } } });
  });
  const { all } = await keep(source, [0]);
  expect(has(all, 'KEPTADDRESS')).toBe(true);
  expect(has(all, 'SECRETTEXT')).toBe(false);
});

test('a link to a page that another one stands in for leads to that one', async () => {
  const source = await make((doc) => {
    const [first, second] = [drawn(doc, '% KEPTPAGE'), drawn(doc, '% REPLACEDPAGE')];
    annotate(first, { Subtype: 'Link', Dest: [second.ref, 'Fit'] });
    annotate(second, { Subtype: 'Text', Contents: PDFString.of('REPLACEDNOTE') });
  });
  const { saved, all } = await keep(source, [0], (result) => new Map([[1, PDFPage.create(result)]]));
  expect(saved.getPageCount()).toBe(2);
  expect(saved.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(saved.getPage(1).ref);
  expect(has(all, 'KEPTPAGE')).toBe(true);
  for (const text of ['REPLACEDPAGE', 'REPLACEDNOTE']) expect(has(all, text)).toBe(false);
});

test('pages whose content cannot be read are named', async () => {
  const source = await make((doc) => {
    drawn(doc, '0 0 9 9 re f');
    // Packed in a way that only a reader of pictures would know.
    drawn(doc, '').node.set(n('Contents'), doc.context.register(doc.context.stream('0 0 9 9 re f', { Filter: 'JPXDecode' })));
  });
  expect((await keep(source, [0, 1])).unread).toEqual([1]);
});

test('content stored as differences from a guess is not taken for commands', async () => {
  const source = await make((doc) => {
    // In rows of four, each byte is stored as its distance from the one above it. pdf-lib unpacks the distances only.
    const content = Buffer.from('/Kept Do');
    const stored = deflateSync(Uint8Array.from([2, ...content.subarray(0, 4), 2, ...content.subarray(4).map((byte, at) => byte - content[at]!)]));
    const page = drawn(doc, '', doc.context.obj({ XObject: { Kept: drawing(doc, '% KEPTDRAWING') } }));
    page.node.set(n('Contents'), doc.context.register(doc.context.stream(stored, { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } })));
  });
  const { all, unread } = await keep(source, [0]);
  expect(has(all, 'KEPTDRAWING')).toBe(true);
  expect(unread).toEqual([0]);
});
